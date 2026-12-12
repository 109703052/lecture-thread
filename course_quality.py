"""Read-only provenance and cautions; absence of a record never proves accuracy."""
import hashlib
import json


def _text(value, limit=600):
    return value[:limit] if isinstance(value, str) else None


class CourseQuality:
    def __init__(self, course_id, raw, corrected, corrected_bytes, manual_bytes, correction_bytes, notes):
        self.raw, self.corrected = raw, corrected
        self.manual, self.corrections, self.checks = {}, {}, []
        self.manual_status = 'missing' if manual_bytes is None else 'invalid'
        self.correction_status = 'missing' if correction_bytes is None else 'invalid'
        self.check_status = 'available' if notes is not None else 'unavailable'
        if manual_bytes is not None:
            try:
                doc = json.loads(manual_bytes)
                if (not isinstance(doc, dict) or doc.get('schema') != 'lecturethread.manual-transcript-edits.v1'
                        or doc.get('youtube_id') != course_id or not isinstance(doc.get('edits'), list)):
                    raise ValueError('invalid manual schema')
                if corrected is None or doc.get('transcript_revision') != hashlib.sha256(corrected_bytes).hexdigest():
                    self.manual_status = 'stale'
                else:
                    edits = {}
                    for row in doc['edits']:
                        i = row.get('segment_id')
                        if (type(i) is not int or not 0 <= i < len(corrected) or i in edits
                                or row.get('original') != corrected[i]['text']
                                or not isinstance(row.get('corrected'), str) or not row['corrected'].strip()
                                or any(k in row and row[k] != corrected[i][k] for k in ('start', 'end'))):
                            raise ValueError('invalid manual mapping')
                        edits[i] = row
                    self.manual, self.manual_status = edits, 'available'
            except (ValueError, TypeError, AttributeError):
                pass
        if correction_bytes is not None:
            try:
                rows = json.loads(correction_bytes)
                if not isinstance(rows, list):
                    raise ValueError('invalid corrections')
                records = {}
                for row in rows:
                    i = row.get('segment_id')
                    if (raw is None or corrected is None or type(i) is not int or not 0 <= i < len(raw)
                            or i in records or row.get('original') != raw[i]['text']
                            or row.get('corrected') != corrected[i]['text']
                            or any(k in row and row[k] != raw[i][k] for k in ('start', 'end'))):
                        raise ValueError('unaligned correction')
                    records[i] = row
                self.corrections, self.correction_status = records, 'available'
            except (ValueError, TypeError, AttributeError):
                pass
        if notes is not None:
            for c, chapter in enumerate(notes['chapters']):
                for check in chapter.get('checks', []):
                    self.checks.append(dict(check, chapter_index=c,
                                            chapter_start=chapter['start'], chapter_end=chapter['end']))

    def summary(self):
        return dict(manual_edits_status=self.manual_status, manual_edit_count=len(self.manual),
                    correction_records_status=self.correction_status,
                    correction_record_count=len(self.corrections),
                    editorial_checks_status=self.check_status, editorial_check_count=len(self.checks),
                    human_audio_review='not_established',
                    interpretation='No record does not mean reviewed or correct. Manual edits are separate, '
                                   'not merged; a correction or a hash match does not prove human listening.')

    def for_sources(self, ids, include_manual_text=False):
        ids = set(ids)
        manual_ids = sorted(ids.intersection(self.manual))
        records = [self.corrections[i] for i in sorted(ids.intersection(self.corrections))]
        checks = []
        for check in self.checks:
            linked = bool(ids.intersection(check['source_ids']))
            chapter_scope = not check['source_ids'] and self.raw is not None and any(
                self.raw[i]['start'] < check['chapter_end'] and self.raw[i]['end'] > check['chapter_start']
                for i in ids)
            if linked or chapter_scope:
                checks.append(dict(time=check['time'], message=_text(check['message']),
                                   message_truncated=len(check['message']) > 600,
                                   scope='source_ids' if linked else 'chapter',
                                   chapter_index=check['chapter_index'], resolution='not_tracked'))
        details = []
        for row in records[:5]:
            detail = dict(source_id=row['segment_id'], declared_status=_text(row.get('status')),
                          audio_verified_claim=row.get('audio_verified') if type(row.get('audio_verified')) is bool else None)
            for key in ('basis', 'reason', 'review_note', 'verification'):
                if isinstance(row.get(key), str):
                    detail[key] = _text(row[key])
                    if len(row[key]) > 600:
                        detail[key + '_truncated'] = True
            details.append(detail)
        result = dict(manual_edits_status=self.manual_status, manual_edit_count=len(manual_ids),
                      corrected_text_changed_count=(sum(self.raw[i]['text'] != self.corrected[i]['text'] for i in ids)
                                                    if self.raw is not None and self.corrected is not None else None),
                      manual_source_ids=manual_ids[:20], manual_source_ids_truncated=len(manual_ids) > 20,
                      correction_records_status=self.correction_status, correction_record_count=len(records),
                      correction_records=details, correction_records_truncated=len(records) > 5,
                      editorial_checks_status=self.check_status, editorial_check_count=len(checks),
                      editorial_checks=checks[:5], editorial_checks_truncated=len(checks) > 5,
                      human_audio_review='not_established')
        if include_manual_text and len(ids) == 1:
            row = self.manual.get(next(iter(ids)))
            result['manual_edit'] = (dict(text=_text(row['corrected'], 4000),
                                          text_truncated=len(row['corrected']) > 4000,
                                          applied_to_returned_transcript=False,
                                          provenance='manual-edits file; not proof of human audio review')
                                     if row else None)
        return result
