"""YouTube CC candidates and an explicit assistant review gate before publication."""
import argparse
import json
import math
import re
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from pipeline_common import atomic_json, digest, exclusive_lock, publish_immutable, read_json


def immutable_json(path, value):
    publish_immutable(path, (json.dumps(value, ensure_ascii=False, indent=2,
                                     allow_nan=False) + '\n').encode('utf-8'))


def choose_track(info, language):
    """Never use YouTube machine-translated tracks as original speech evidence."""
    for kind, key in (('manual', 'subtitles'), ('automatic', 'automatic_captions')):
        tracks = info.get(key) or {}
        for lang in sorted(tracks, key=lambda code: (code != language, code)):
            # Regional variants are allowed, but not a different base language.
            if lang.removesuffix('-orig').split('-')[0] != language.split('-')[0]:
                continue
            for track in tracks[lang]:
                query = parse_qs(urlparse(track.get('url', '')).query)
                if track.get('ext') == 'json3' and track.get('url') and 'tlang' not in query:
                    return dict(kind=kind, language=lang, track=track)
    return None


def fetch_caption(url, language):
    import yt_dlp
    with yt_dlp.YoutubeDL({'skip_download': True, 'noplaylist': True,
                          'quiet': True, 'socket_timeout': 30,
                          'extractor_args': {'youtube': {'skip': ['translated_subs']}}}) as ydl:
        info = ydl.extract_info(url, download=False)
        selected = choose_track(info, language)
        if selected is None:
            return None, dict(kind='unavailable', reason='No matching non-machine-translated JSON3 track')
        with ydl.urlopen(selected['track']['url']) as response:
            raw = response.read(32 * 1024 * 1024 + 1)
        if len(raw) > 32 * 1024 * 1024:
            raise ValueError('Subtitle exceeds 32 MiB')
        return raw, dict(kind=selected['kind'], language=selected['language'],
                         name=selected['track'].get('name', ''), format='json3',
                         video_id=info.get('id'), video_duration=info.get('duration'))


def parse_json3(value, duration):
    """Preserve cue text/timing; overlapping/rolling cues are flags, never deduped globally."""
    rows, flags = [], []
    for index, event in enumerate(value.get('events', [])):
        text = ''.join(seg.get('utf8', '') for seg in event.get('segs', [])).strip()
        if not text:
            continue
        start_ms = float(event['tStartMs'])
        start = start_ms / 1000
        # Add in the source's millisecond domain: adding fractional seconds
        # manufactured tiny overlaps at adjacent cue boundaries (e.g. .1+.2).
        end = (start_ms + float(event['dDurationMs'])) / 1000
        if not (math.isfinite(start) and math.isfinite(end) and 0 <= start < end <= duration + .5):
            raise ValueError(f'Invalid caption timing at event {index}')
        if rows and start < rows[-1]['start']:
            raise ValueError('Non-monotonic captions')
        if event.get('aAppend') or (rows and start < rows[-1]['end']):
            flags.append(dict(segment_id=len(rows), issue='overlap_or_rolling_caption'))
        if rows and rows[-1]['text'] == text:
            flags.append(dict(segment_id=len(rows), issue='consecutive_repetition'))
        rows.append(dict(start=start, end=end, text=text))
    if not rows:
        raise ValueError('No text cues in captions')
    return rows, flags


def prepare(worker, language):
    if not re.fullmatch(r'[a-z]{2,3}', language):
        raise ValueError('Use a spoken-language code such as zh or en, not a regional subtitle code')
    folder = worker.folder / 'transcript-source'
    folder.mkdir(exist_ok=True)
    context = dict(schema=1, job_sha256=digest(worker.folder / 'job.json'),
                   media_sha256=digest(worker.media), language=language,
                   duration=read_json(worker.folder / 'media.json')['duration'])
    if (folder / 'candidate.json').exists():
        packet = read_json(folder / 'candidate.json')
        if packet['context'] != context:
            raise ValueError('Subtitle candidate belongs to different job/media/language')
        for name, expected in packet['artifacts'].items():
            if digest(folder / name) != expected:
                raise ValueError(f'Subtitle candidate changed: {name}')
        return folder, packet
    # Binding also protects a raw download left by an interrupted preparation.
    immutable_json(folder / 'context.json', context)
    raw_path = folder / 'youtube-original.json3'
    source_path = folder / 'source.json'
    if not source_path.exists():
        if worker.config['youtube_id']:
            raw, source = fetch_caption(worker.config['source'], language)
        else:
            raw, source = None, dict(kind='unavailable', reason='Local media has no YouTube CC source')
        if raw is not None:
            publish_immutable(raw_path, raw)
            source['raw_sha256'] = digest(raw_path)
        immutable_json(source_path, source)
    source = read_json(source_path)
    artifacts = {'source.json': digest(source_path), 'context.json': digest(folder / 'context.json')}
    packet = dict(context=context, source=source, artifacts=artifacts, state='local_required')
    if source['kind'] != 'unavailable':
        if digest(raw_path) != source['raw_sha256']:
            raise ValueError('Raw caption checksum mismatch')
        artifacts[raw_path.name] = digest(raw_path)
        try:
            rows, flags = parse_json3(read_json(raw_path), context['duration'])
        except (ValueError, KeyError, TypeError) as error:
            packet['reason'] = f'Invalid caption structure: {error}'
        else:
            immutable_json(folder / 'youtube-transcript.json', rows)
            artifacts['youtube-transcript.json'] = digest(folder / 'youtube-transcript.json')
            packet.update(state='review_required', segment_count=len(rows), flags=flags)
    immutable_json(folder / 'candidate.json', packet)
    return folder, packet


def validate_review(folder, packet, review):
    if review.get('candidate_sha256') != digest(folder / 'candidate.json'):
        raise ValueError('Review does not match this subtitle candidate')
    if review.get('decision') not in ('accept', 'retranscribe', 'uncertain'):
        raise ValueError('Review decision must be accept, retranscribe or uncertain')
    if not isinstance(review.get('reviewer'), str) or not review['reviewer'].strip():
        raise ValueError('Review must identify its AI reviewer')
    if not isinstance(review.get('reason'), str) or not review['reason'].strip():
        raise ValueError('Review must explain its decision')
    ids = review.get('reviewed_segment_ids')
    if not isinstance(ids, list) or any(type(i) is not int for i in ids) or sorted(ids) != list(range(packet['segment_count'])):
        raise ValueError('Review must cover every subtitle segment exactly once')
    if review.get('scope') != 'text_and_timing':
        raise ValueError('Use text_and_timing; this gate does not certify audio fidelity')
    issues = review.get('issues')
    if not isinstance(issues, list):
        raise ValueError('Review must include an issues list')
    for issue in issues:
        if (type(issue.get('segment_id')) is not int or
                not 0 <= issue['segment_id'] < packet['segment_count'] or
                not isinstance(issue.get('reason'), str) or not issue['reason'].strip()):
            raise ValueError('Review issue needs a valid segment_id and reason')
    if review['decision'] == 'retranscribe' and not issues:
        raise ValueError('Retranscription decision requires specific problematic segments')


def acquire(worker, language, review_path=None):
    folder, packet = prepare(worker, language)
    decision = 'retranscribe'
    review = None
    if packet['state'] == 'review_required':
        if review_path is None:
            worker.status.update(state='review_required', current_stage='transcript_review',
                                 transcript_review=str(folder / 'candidate.json'), error=None)
            worker.save()
            print(f'AI review required: {folder / "candidate.json"}\n'
                  f'Read all segments: {folder / "youtube-transcript.json"}')
            return False
        review = read_json(review_path)
        validate_review(folder, packet, review)
        decision = review['decision']
        if decision == 'uncertain':
            # Preserve each uncertain review without preventing a later resolved review.
            immutable_json(folder / f'uncertain-{digest(review_path)}.json', review)
            worker.status.update(state='review_required', current_stage='transcript_review', error=None)
            worker.save()
            print('Review uncertain: inspect evidence before accepting or retranscribing.')
            return False
        immutable_json(folder / 'review.json', review)
    if decision == 'accept':
        candidate = folder / 'youtube-transcript.json'
        target = worker.course / 'transcript.json'
        publish_immutable(target, candidate.read_bytes())
    else:
        # Uses existing run.py/CUDA setup and immutable ASR recovery receipt.
        # Language is explicit here; the legacy worker defaults to zh.
        worker.transcribe(language=language)
        target = worker.course / 'transcript.json'
        publish_immutable(folder / 'local-transcript.json', target.read_bytes())
    immutable_json(folder / 'selection.json', dict(
        schema=1, candidate_sha256=digest(folder / 'candidate.json'),
        selected='youtube_cc' if decision == 'accept' else 'local_whisper',
        transcript_sha256=digest(target), language=language,
        review_sha256=digest(folder / 'review.json') if review else None,
        reason=review['reason'] if review else packet.get('reason', packet['source'].get('reason')),
        audio_fidelity_verified=False))
    return True


def main(argv=None):
    from lecture_pipeline import Worker, PIPELINE_LOCK, create_job
    parser = argparse.ArgumentParser(description=__doc__)
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument('--job', type=Path)
    inputs.add_argument('--source')
    parser.add_argument('--id')
    parser.add_argument('--title')
    parser.add_argument('--language', required=True, help='Spoken language, e.g. zh or en')
    parser.add_argument('--review', type=Path, help='AI-authored review JSON bound to candidate hash')
    args = parser.parse_args(argv)
    if not re.fullmatch(r'[a-z]{2,3}', args.language):
        parser.error('Use a spoken-language code such as zh or en')
    if args.job and (args.id or args.title):
        parser.error('--id/--title are only for --source')
    with exclusive_lock(PIPELINE_LOCK):
        if args.source:
            args.job = create_job(args.source, args.id, args.title)
            config = read_json(args.job / 'job.json')
            config.update(authoring_mode='codex-direct', transcript_policy='youtube-cc-ai-review',
                          transcript_language=args.language)
            atomic_json(args.job / 'job.json', config)
            status = read_json(args.job / 'status.json')
            status['job_sha256'] = digest(args.job / 'job.json')
            atomic_json(args.job / 'status.json', status)
            print(f'Job: {args.job}')
        worker = Worker(args.job.resolve())
        if digest(worker.folder / 'job.json') != worker.status['job_sha256']:
            raise ValueError('Job configuration changed')
        if worker.config.get('transcript_language', args.language) != args.language:
            raise ValueError('Spoken language differs from the job configuration')
        worker.recover_child()
        entry = worker.status['stages'].get('transcribe', {})
        if entry.get('state') == 'completed':
            worker.stage('transcribe', lambda: [])  # verify existing artifacts; never replace originals
            print('Existing transcript verified; no new source selected.')
            return 0
        if (worker.course / 'transcript.json').exists() and not (worker.folder / 'transcript-source').exists():
            raise ValueError('Existing original has no CC selection record; refusing replacement')
        worker.stage('source', worker.source)
        worker.current = 'transcribe'
        worker.status.update(state='running', current_stage='transcribe', error=None)
        worker.save()
        try:
            if acquire(worker, args.language, args.review.resolve() if args.review else None):
                artifacts = [worker.course / 'transcript.json', *sorted((worker.folder / 'transcript-source').iterdir())]
                worker.stage('transcribe', lambda: [p for p in artifacts if p.is_file()])
                worker.status.update(state='review_required', current_stage='transcript_ready', error=None)
                worker.save()
                print('Transcript ready for visual evidence and direct authoring.')
        except Exception as error:
            worker.status.update(state='failed', current_stage='transcribe', error=str(error))
            worker.save()
            raise
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
