"""白話解說 layer: the authoring round trip, the reader's 白話對照 view, and outdated explanations stopping the build."""
import json
import re

import pytest

from build_reader import build as build_reader
from editorial_publish import audit_publication, publish
from explanation_layer import build, check_part, load_explanations, main, markdown_errors, prep
from pipeline_common import atomic_json, read_json
from test_editorial_publish import editorial_course  # noqa: F401  (the shared direct-authored course)

EXPLAINED = {
    'p0': ('原理解釋：先看問題', '這段在講：第一段要解決的問題。\n\n- **它是什麼**：直接撰寫的第一段。'),
    'p1': ('條件與例子', '這段在講：什麼條件下成立。\n\n| 條件 | 白話解釋 |\n|---|---|\n| 第二段 | 直接撰寫的第二段 |'),
    'p2': ('結論', '這段在講：最後的結論。\n\n**一句話記住**：直接撰寫的第三段。'),
}


def write_parts(work, texts=EXPLAINED):
    for src in sorted(work.glob('E*.src.json')):
        items = read_json(src)['items']
        atomic_json(src.with_name(src.name.replace('.src.', '.out.')),
                    dict(items=[dict(key=i['key'], heading=texts[i['key']][0], text=texts[i['key']][1]) for i in items]))


def explained_course(editorial_course, work):
    root, out, tx, evidence, doc, manifest = editorial_course
    publish(manifest)
    prep(out, work, 2)
    write_parts(work)
    build(out, work)
    return root, out, doc, manifest


def test_written_explanations_reach_the_reader(editorial_course, tmp_path):
    root, out, *_, manifest = editorial_course
    publish(manifest)
    assert 'id="explain-data"' not in (root/'index.html').read_text(encoding='utf-8')
    work = tmp_path/'work'
    prep(out, work, 2)
    # Parts split at chapter edges; each section gives the notes (source of truth) and the lecturer's words.
    assert sorted(p.name for p in work.glob('E*.src.json')) == ['E1.src.json', 'E2.src.json']
    assert [i['key'] for i in read_json(work/'E1.src.json')['items']] == ['p0', 'p1']
    sheet = (work/'E1.md').read_text(encoding='utf-8')
    assert '【講義原文（已審過，內容以此為準）】' in sheet and '直接撰寫的第一段。' in sheet and '【狀態】新寫' in sheet
    assert not (work/'E1.out.json').exists()
    write_parts(work)
    for part in ('E1', 'E2'):
        summary, errors, _ = check_part(work, part)
        assert errors == [], summary
    build(out, work)
    saved = read_json(out/'explanations.json')
    assert saved['schema'] == 1 and [i['key'] for i in saved['items']] == ['p0', 'p1', 'p2']
    assert all(len(i['notes_sha256']) == 64 for i in saved['items'])
    publish(manifest)
    page = (root/'index.html').read_text(encoding='utf-8')
    shown = json.loads(re.search(r'id="explain-data">(.*?)</script>', page)[1])['items']
    assert shown[1] == dict(key='p1', first=1, last=1, chapter='第一章', heading='條件與例子', text=EXPLAINED['p1'][1])
    assert 'notes_sha256' not in page and '// explain-view:start' in page
    assert audit_publication(manifest)['metadata_valid']
    (out/'explanations.json').unlink()
    with pytest.raises(ValueError, match='no explanations'):
        audit_publication(manifest)


def test_changed_notes_must_update_their_explanation(editorial_course, tmp_path):
    root, out, doc, manifest = explained_course(editorial_course, tmp_path/'work')
    doc['chapters'][0]['paragraphs'][1]['text'] = '改寫過的第二段。'
    atomic_json(out/'editorial_chapters.json', doc)
    with pytest.raises(ValueError, match='older than the notes for p1'):
        build_reader(manifest)
    assert main(['status', '--course', str(manifest)]) == 1
    # A part prepared before the notes changed cannot be built over them.
    with pytest.raises(ValueError, match='notes changed after prep'):
        build(out, tmp_path/'work')
    again = tmp_path/'again'
    prep(out, again, 2)
    sheet = (again/'E1.md').read_text(encoding='utf-8')
    assert '【狀態】需更新' in sheet and '【狀態】已是最新' in sheet and '改寫過的第二段。' in sheet
    assert read_json(again/'E1.out.json')['items'][1]['text'] == EXPLAINED['p1'][1]
    write_parts(again, dict(EXPLAINED, p1=('條件與例子', '這段在講：改寫過的第二段。')))
    build(out, again)
    assert main(['status', '--course', str(manifest)]) == 0
    build_reader(manifest)
    assert '這段在講：改寫過的第二段。' in (root/'index.html').read_text(encoding='utf-8')


def test_split_or_merged_notes_are_not_matched_to_old_explanations(editorial_course, tmp_path):
    root, out, doc, manifest = explained_course(editorial_course, tmp_path/'work')
    first, second = doc['chapters'][0]['paragraphs']
    doc['chapters'][0]['paragraphs'] = [dict(first, text=first['text']+second['text'], source_ids=[0, 1])]
    with pytest.raises(ValueError, match='split or merged'):
        load_explanations(out, doc)
    # A new paragraph without an explanation yet is seeded empty, so the checker refuses the part until it is written.
    atomic_json(out/'editorial_chapters.json', doc)
    again = tmp_path/'again'
    prep(out, again, 1)
    assert [i['text'] for i in read_json(again/'E1.out.json')['items']] == ['', EXPLAINED['p2'][1]]
    assert any('empty text' in e for e in check_part(again, 'E1')[1])


def test_checker_keeps_the_reader_markdown_and_labels(tmp_path):
    notes = '容量 512 B，用 LBA 定址。\n\n> **整理補充**：外加的說明。'
    atomic_json(tmp_path/'E1.src.json', dict(items=[dict(key='p0', chapter='章', heading='標題', text=notes, first=0, last=0,
                                                          notes_sha256='x', state='新寫')]))
    atomic_json(tmp_path/'E1.out.json', dict(items=[dict(key='p0', heading='標題', text='### 大標\n容量很大。')]))
    summary, errors, warnings = check_part(tmp_path, 'E1')
    assert any('subheadings' in e for e in errors) and any('整理補充' in e for e in errors)
    assert any("['512']" in w for w in warnings) and any("['LBA']" in w for w in warnings)
    assert any('這段在講' in w for w in warnings)
    assert markdown_errors('| a | b |\n|---|---|\n| 1 |') == [
        "table starting '| a | b |': rows have different column counts [1, 2]"]
    # Leading callouts (exam markers, notes) may come before the lead.
    atomic_json(tmp_path/'E1.out.json', dict(items=[dict(key='p0', heading='標題', text=(
        '> **注意**：先看這個。\n\n這段在講：容量 512 B，用 LBA 定址。\n\n> **整理補充**：外加的說明。'))]))
    summary, errors, warnings = check_part(tmp_path, 'E1')
    assert errors == [] and warnings == [], summary
