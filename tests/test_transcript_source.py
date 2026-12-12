import json
import tempfile
from pathlib import Path
from types import SimpleNamespace

import pytest

import transcript_source as cc
from pipeline_common import atomic_json, digest, read_json


@pytest.fixture
def tmp_path():
    parent = Path(__file__).resolve().parents[1] / 'data/tmp'
    parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='cc-test-', dir=parent) as folder:
        yield Path(folder)


def json3(text='CPU executes instructions'):
    return {'events': [{'tStartMs': 1000, 'dDurationMs': 2000, 'segs': [{'utf8': text}]}]}


@pytest.fixture
def worker(tmp_path):
    course = tmp_path / 'course'
    course.mkdir()
    media = tmp_path / 'video.mp4'
    media.write_bytes(b'media')
    atomic_json(tmp_path / 'job.json', {'source': 'youtube'})
    atomic_json(tmp_path / 'media.json', {'duration': 10})
    calls = []
    def transcribe(language):
        calls.append(language)
        atomic_json(course / 'transcript.json', [{'start': 1, 'end': 3, 'text': 'Local ASR'}])
    return SimpleNamespace(folder=tmp_path, course=course, media=media,
        config={'youtube_id': 'abc', 'source': 'https://www.youtube.com/watch?v=abcdefghijk'},
        status={}, save=lambda: None, transcribe=transcribe, calls=calls)


def fetched(monkeypatch):
    monkeypatch.setattr(cc, 'fetch_caption', lambda *_: (
        json.dumps(json3()).encode(), {'kind': 'manual', 'language': 'en', 'format': 'json3'}))


def review(folder, decision='accept'):
    return dict(candidate_sha256=digest(folder / 'candidate.json'), reviewer='Codex',
                decision=decision, reason='Reviewed complete candidate text and timing',
                reviewed_segment_ids=[0], scope='text_and_timing', issues=[])


def test_original_language_and_manual_priority():
    def track(url):
        return [{'ext': 'json3', 'url': url}]
    info = {'subtitles': {'en': track('https://x?lang=en')},
            'automatic_captions': {'en-orig': track('https://x?lang=en')}}
    assert cc.choose_track(info, 'en')['kind'] == 'manual'
    info['subtitles']['en'] = track('https://x?lang=ja&tlang=en')
    assert cc.choose_track(info, 'en')['kind'] == 'automatic'
    assert cc.choose_track(info, 'zh') is None


def test_cues_preserve_repeat_and_flag_overlap():
    value = json3()
    value['events'].append(dict(value['events'][0], tStartMs=2000))
    rows, flags = cc.parse_json3(value, 10)
    assert len(rows) == 2 and rows[0]['text'] == rows[1]['text']
    assert {flag['issue'] for flag in flags} == {'overlap_or_rolling_caption', 'consecutive_repetition'}


def test_adjacent_millisecond_cues_do_not_get_float_overlap_flags():
    value = {'events': [
        {'tStartMs': 100, 'dDurationMs': 200, 'segs': [{'utf8': 'one'}]},
        {'tStartMs': 300, 'dDurationMs': 200, 'segs': [{'utf8': 'two'}]},
    ]}
    rows, flags = cc.parse_json3(value, 10)
    assert rows[0]['end'] == rows[1]['start'] == .3
    assert flags == []


@pytest.mark.parametrize('start,length', [(-1, 1000), (1000, 0), (1000, 100000), (float('nan'), 10)])
def test_bad_timing_rejected(start, length):
    value = json3()
    value['events'][0].update(tStartMs=start, dDurationMs=length)
    with pytest.raises(ValueError):
        cc.parse_json3(value, 10)


def test_review_gate_then_accept_without_asr(worker, monkeypatch):
    fetched(monkeypatch)
    assert cc.acquire(worker, 'en') is False
    assert worker.status['state'] == 'review_required'
    assert not (worker.course / 'transcript.json').exists()
    folder = worker.folder / 'transcript-source'
    path = worker.folder / 'review.json'
    atomic_json(path, review(folder))
    assert cc.acquire(worker, 'en', path)
    assert not worker.calls
    assert read_json(folder / 'selection.json')['selected'] == 'youtube_cc'
    assert read_json(worker.course / 'transcript.json')[0]['text'] == 'CPU executes instructions'


def test_rejected_cc_preserved_alongside_local(worker, monkeypatch):
    fetched(monkeypatch)
    cc.acquire(worker, 'en')
    folder = worker.folder / 'transcript-source'
    original = (folder / 'youtube-original.json3').read_bytes()
    value = review(folder, 'retranscribe')
    value['issues'] = [{'segment_id': 0, 'reason': 'Text does not form intelligible speech'}]
    path = worker.folder / 'review.json'
    atomic_json(path, value)
    assert cc.acquire(worker, 'en', path)
    assert worker.calls == ['en']
    assert (folder / 'youtube-original.json3').read_bytes() == original
    assert (folder / 'local-transcript.json').exists()


def test_uncertain_does_not_start_asr(worker, monkeypatch):
    fetched(monkeypatch)
    cc.acquire(worker, 'en')
    folder = worker.folder / 'transcript-source'
    path = worker.folder / 'review.json'
    atomic_json(path, review(folder, 'uncertain'))
    assert not cc.acquire(worker, 'en', path)
    assert not worker.calls
    assert list(folder.glob('uncertain-*.json'))


def test_missing_cc_uses_local(worker, monkeypatch):
    monkeypatch.setattr(cc, 'fetch_caption', lambda *_: (None, {'kind': 'unavailable', 'reason': 'No track'}))
    assert cc.acquire(worker, 'zh')
    assert worker.calls == ['zh']


def test_network_failure_is_not_a_quality_decision(worker, monkeypatch):
    def fail(*_):
        raise RuntimeError('HTTP 429')
    monkeypatch.setattr(cc, 'fetch_caption', fail)
    with pytest.raises(RuntimeError, match='429'):
        cc.acquire(worker, 'en')
    assert not worker.calls
    assert not (worker.folder / 'transcript-source/candidate.json').exists()


@pytest.mark.parametrize('change', ['hash', 'coverage', 'scope', 'issues'])
def test_review_binding_and_completeness(worker, monkeypatch, change):
    fetched(monkeypatch)
    folder, packet = cc.prepare(worker, 'en')
    value = review(folder)
    if change == 'hash':
        value['candidate_sha256'] = 'wrong'
    elif change == 'coverage':
        value['reviewed_segment_ids'] = []
    elif change == 'scope':
        value['scope'] = 'audio_verified'
    else:
        value['issues'] = [{'segment_id': 99, 'reason': 'invalid'}]
    with pytest.raises(ValueError):
        cc.validate_review(folder, packet, value)


def test_candidate_damage_fails_closed(worker, monkeypatch):
    fetched(monkeypatch)
    folder, _ = cc.prepare(worker, 'en')
    (folder / 'youtube-transcript.json').write_text('[]')
    with pytest.raises(ValueError, match='changed'):
        cc.prepare(worker, 'en')


def test_resume_reuses_download_and_rejects_language_change(worker, monkeypatch):
    fetched(monkeypatch)
    cc.prepare(worker, 'en')
    monkeypatch.setattr(cc, 'fetch_caption', lambda *_: pytest.fail('Unexpected download'))
    cc.prepare(worker, 'en')
    with pytest.raises(ValueError, match='different'):
        cc.prepare(worker, 'zh')


def test_bad_structure_falls_back_with_reason(worker, monkeypatch):
    monkeypatch.setattr(cc, 'fetch_caption', lambda *_: (b'{"events": []}', {'kind': 'automatic'}))
    assert cc.acquire(worker, 'en')
    selection = read_json(worker.folder / 'transcript-source/selection.json')
    assert 'Invalid caption structure' in selection['reason']


def test_cli_new_job_review_and_resume_without_models(tmp_path, monkeypatch):
    import lecture_pipeline as pipeline
    monkeypatch.setattr(pipeline, 'JOBS', tmp_path / 'jobs')
    monkeypatch.setattr(pipeline, 'PIPELINE_LOCK', tmp_path / 'pipeline.lock')
    def source(self):
        self.media.parent.mkdir(exist_ok=True)
        self.media.write_bytes(b'video')
        atomic_json(self.folder / 'media.json', {'duration': 10})
        return [self.media, self.folder / 'media.json']
    monkeypatch.setattr(pipeline.Worker, 'source', source)
    monkeypatch.setattr(pipeline.Worker, 'transcribe', lambda *_args, **_kwargs: pytest.fail('Unexpected model'))
    fetched(monkeypatch)
    assert cc.main(['--source', 'https://www.youtube.com/watch?v=abcdefghijk',
                    '--id', 'cc-course', '--language', 'en']) == 0
    job = tmp_path / 'jobs/cc-course'
    assert read_json(job / 'job.json')['authoring_mode'] == 'codex-direct'
    assert read_json(job / 'status.json')['state'] == 'review_required'
    path = tmp_path / 'review.json'
    atomic_json(path, review(job / 'transcript-source'))
    assert cc.main(['--job', str(job), '--language', 'en', '--review', str(path)]) == 0
    assert read_json(job / 'status.json')['stages']['transcribe']['state'] == 'completed'
    monkeypatch.setattr(cc, 'fetch_caption', lambda *_: pytest.fail('Unexpected network'))
    assert cc.main(['--job', str(job), '--language', 'en']) == 0
    (job / 'transcript-source/youtube-original.json3').write_text('{}')
    with pytest.raises(ValueError, match='產物遭變動'):
        cc.main(['--job', str(job), '--language', 'en'])
