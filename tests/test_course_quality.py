"""Quality claims must be source-bound, revision-bound and never imply human listening."""
import hashlib
import json

import pytest

from course_query import CourseQueryError
from test_course_query import synthetic, workspace, write_json, tree_state  # noqa: F401


def records(root):
    folder = root / 'web/course'
    raw = json.loads((folder / 'transcript.json').read_text(encoding='utf-8'))
    corrected = json.loads((folder / 'transcript.corrected.json').read_text(encoding='utf-8'))
    manual = dict(schema='lecturethread.manual-transcript-edits.v1', youtube_id='synthetic',
                  transcript_revision=hashlib.sha256((folder / 'transcript.corrected.json').read_bytes()).hexdigest(),
                  edits=[dict(segment_id=1, original=corrected[1]['text'], corrected='Manual alternative',
                              start=corrected[1]['start'], end=corrected[1]['end'])])
    corrections = [dict(segment_id=1, original=raw[1]['text'], corrected=corrected[1]['text'],
                        start=raw[1]['start'], end=raw[1]['end'], status='uncertain',
                        basis='Slide-based correction, no audio review', review_note='Check the spoken term',
                        audio_verified=False)]
    write_json(folder / 'transcript.manual-edits.json', manual)
    write_json(folder / 'transcript.corrections.json', corrections)
    notes = json.loads((folder / 'editorial_chapters.json').read_text(encoding='utf-8'))
    notes['chapters'][0]['checks'] = [dict(time=5, source_ids=[1], message='Slide and speech may disagree')]
    write_json(folder / 'editorial_chapters.json', notes)
    return folder, manual, corrections


def test_quality_reaches_search_notes_context_and_course_list_without_writes(synthetic):
    queries, root = synthetic
    folder, _, _ = records(root)
    before = tree_state(root)
    listing = queries.list_courses()['data']['courses'][0]['quality']
    assert listing['manual_edit_count'] == 1 and listing['editorial_check_count'] == 1
    assert listing['human_audio_review'] == 'not_established'
    result = queries.search_course('synthetic', 'Enqueue')['data']['results'][0]['quality']
    assert result['manual_source_ids'] == [1]
    assert result['correction_records'][0]['declared_status'] == 'uncertain'
    assert result['editorial_checks'][0]['resolution'] == 'not_tracked'
    notes = queries.search_course('synthetic', '先進先出', layer='editorial_notes')['data']['results'][0]
    assert notes['quality']['manual_edit_count'] == 1
    sources = queries.get_source_context('synthetic', [0], before=0, after=1)['data']['sources']
    neighbour = sources[0]['context_after'][0]
    assert neighbour['quality']['manual_edit']['text'] == 'Manual alternative'
    assert neighbour['corrected_text'] != 'Manual alternative'
    assert neighbour['quality']['manual_edit']['applied_to_returned_transcript'] is False
    assert neighbour['quality']['corrected_text_changed_count'] == 1
    assert sources[0]['quality']['manual_edit'] is None
    assert tree_state(root) == before


@pytest.mark.parametrize('mutation,status', [('hash', 'stale'), ('course', 'invalid'), ('id', 'invalid'),
                                          ('original', 'invalid'), ('time', 'invalid'), ('duplicate', 'invalid')])
def test_unbound_manual_text_is_never_presented_as_applicable(synthetic, mutation, status):
    queries, root = synthetic
    folder, manual, _ = records(root)
    if mutation == 'hash': manual['transcript_revision'] = 'old'
    if mutation == 'course': manual['youtube_id'] = 'another-course'
    if mutation == 'id': manual['edits'][0]['segment_id'] = True
    if mutation == 'original': manual['edits'][0]['original'] = 'wrong'
    if mutation == 'time': manual['edits'][0]['start'] = 999
    if mutation == 'duplicate': manual['edits'].append(manual['edits'][0])
    write_json(folder / 'transcript.manual-edits.json', manual)
    result = queries.get_source_context('synthetic', [1], before=0, after=0)['data']['sources'][0]['quality']
    assert result['manual_edits_status'] == status and result['manual_edit'] is None


def test_missing_or_corrupt_quality_records_do_not_claim_reviewed(synthetic):
    queries, root = synthetic
    result = queries.get_source_context('synthetic', [1])['data']['sources'][0]['quality']
    assert result['manual_edits_status'] == result['correction_records_status'] == 'missing'
    assert result['human_audio_review'] == 'not_established'
    for name in ('transcript.corrections.json', 'transcript.manual-edits.json'):
        (root / 'web/course' / name).write_text('{broken', encoding='utf-8')
    result = queries.get_source_context('synthetic', [1])['data']['sources'][0]['quality']
    assert result['manual_edits_status'] == result['correction_records_status'] == 'invalid'


def test_stale_correction_record_is_rejected_and_quality_changes_revision(synthetic):
    queries, root = synthetic
    folder, _, corrections = records(root)
    revision = queries.list_courses()['data']['courses'][0]['revision']
    corrections[0]['review_note'] = 'Updated caution'
    write_json(folder / 'transcript.corrections.json', corrections)
    with pytest.raises(CourseQueryError, match='changed'):
        queries.get_source_context('synthetic', [1], expected_revision=revision)
    corrections[0]['corrected'] = 'obsolete text'
    write_json(folder / 'transcript.corrections.json', corrections)
    quality = queries.get_source_context('synthetic', [1])['data']['sources'][0]['quality']
    assert quality['correction_records_status'] == 'invalid' and quality['correction_records'] == []


def test_chapter_wide_cautions_and_truncation_are_explicit(synthetic):
    queries, root = synthetic
    folder, _, _ = records(root)
    path = folder / 'editorial_chapters.json'
    notes = json.loads(path.read_text(encoding='utf-8'))
    notes['chapters'][0]['checks'] = [dict(time=0, source_ids=[], message='x' * 700) for _ in range(7)]
    write_json(path, notes)
    quality = queries.get_source_context('synthetic', [0], before=0, after=0)['data']['sources'][0]['quality']
    assert quality['editorial_check_count'] == 7 and quality['editorial_checks_truncated']
    assert quality['editorial_checks'][0]['scope'] == 'chapter'
    assert quality['editorial_checks'][0]['message_truncated']


def test_declared_audio_verification_is_not_promoted_to_human_review(synthetic):
    queries, root = synthetic
    folder, _, corrections = records(root)
    corrections[0]['audio_verified'] = True
    write_json(folder / 'transcript.corrections.json', corrections)
    quality = queries.get_source_context('synthetic', [1])['data']['sources'][0]['quality']
    assert quality['correction_records'][0]['audio_verified_claim'] is True
    assert quality['human_audio_review'] == 'not_established'


def test_legacy_correction_without_times_binds_to_source_text_but_wrong_time_is_rejected(synthetic):
    queries, root = synthetic
    folder, _, corrections = records(root)
    corrections[0].pop('start')
    corrections[0].pop('end')
    write_json(folder / 'transcript.corrections.json', corrections)
    quality = queries.get_source_context('synthetic', [1])['data']['sources'][0]['quality']
    assert quality['correction_records_status'] == 'available'
    assert quality['correction_records'][0]['declared_status'] == 'uncertain'
    corrections[0]['start'] = 999
    write_json(folder / 'transcript.corrections.json', corrections)
    quality = queries.get_source_context('synthetic', [1])['data']['sources'][0]['quality']
    assert quality['correction_records_status'] == 'invalid'
