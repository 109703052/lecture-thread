"""白話解說 layer: a plain-language explanation of every notes paragraph, shown in the reader's 白話對照 view.

The notes (course_dir/editorial_chapters.json) stay the source of truth. course_dir/explanations.json holds one
item per editorial paragraph, in order, tied to that paragraph's source-ID range and to a hash of the notes text
it explains. A notes paragraph that changes after its explanation was written makes the reader build fail until
the explanation is updated, so the two are revised in the same round.

Authoring follows profiles/computer-science/explanation-spec.md. Work files live in data/explain-work/<course id>/.

  prep    split the lecture into writer parts: E<k>.src.json and E<k>.md (notes + the lecturer's words);
          an existing explanation seeds E<k>.out.json, with outdated sections marked for rewriting
  check   check one written part, e.g. E2 (exit 1 on errors; read every warning)
  render  whole-lecture views for the coherence pass: ALL.md and MAP.md
  build   collect the checked parts into course_dir/explanations.json
  status  report missing or outdated explanations (exit 1 if any)
"""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import sys

from pipeline_common import atomic_json, digest, read_json

ROOT = Path(__file__).resolve().parent
FILE = 'explanations.json'
KIND = '白話解說'
NOTE = ('Plain-language explanation of each notes paragraph, written from the reviewed notes and the lecturer\'s '
        'words; facts beyond both are marked 整理補充. The notes stay the source of truth.')
FIELDS = ('key', 'first', 'last', 'chapter', 'heading', 'text')


def notes_paragraphs(editorial):
    return [(chapter['title'], paragraph) for chapter in editorial['chapters'] for paragraph in chapter['paragraphs']]


def notes_hash(paragraph):
    return hashlib.sha256((paragraph['heading'] + '\n' + paragraph['text']).encode('utf-8')).hexdigest()


def compare(doc, editorial):
    """Explained, outdated and missing notes paragraphs; ValueError when the file no longer fits the notes."""
    if not isinstance(doc, dict) or doc.get('schema') != 1 or not isinstance(doc.get('items'), list):
        raise ValueError(f'{FILE} must be schema 1 with an items list')
    paras, items = notes_paragraphs(editorial), doc['items']
    if len(items) != len(paras):
        raise ValueError(f'{FILE} has {len(items)} explanations for {len(paras)} notes paragraphs; '
                         'the notes were split or merged: run explanation_layer.py prep, rewrite, then build')
    stale = []
    for k, (item, (title, para)) in enumerate(zip(items, paras)):
        if not isinstance(item, dict) or item.get('key') != f'p{k}':
            raise ValueError(f'{FILE} item {k} must have key p{k}')
        if (item.get('first'), item.get('last'), item.get('chapter')) != (para['source_ids'][0], para['source_ids'][-1], title):
            raise ValueError(f'{FILE} p{k} no longer matches its notes paragraph (source range or chapter changed)')
        for field in ('heading', 'text'):
            if not isinstance(item.get(field), str) or not item[field].strip():
                raise ValueError(f'{FILE} p{k} needs a non-empty {field}')
        if '\n' in item['heading']:
            raise ValueError(f'{FILE} p{k} heading must be one line')
        if item.get('notes_sha256') != notes_hash(para):
            stale.append(item['key'])
    return stale


def load_explanations(course_dir, editorial):
    """Items for the reader, or None when the course has no explanations; outdated ones stop the build."""
    path = Path(course_dir)/FILE
    if not path.is_file():
        return None
    if editorial is None:
        raise ValueError(f'{FILE} explains editorial notes, but the course has no editorial_chapters.json')
    doc = read_json(path)
    stale = compare(doc, editorial)
    if stale:
        raise ValueError(f'白話解說 is older than the notes for {", ".join(stale[:20])}'
                         f'{" …" if len(stale) > 20 else ""}: the notes changed after these explanations were written. '
                         'Update them (explanation_layer.py prep, edit, check, build) before building the reader')
    return [{field: item[field] for field in FIELDS} for item in doc['items']]


def view_parts(items):
    """(CSS, end-of-body markup) of the 白話對照 view carrying these explanations."""
    view_css = (ROOT/'explain_view.css').read_text(encoding='utf-8')
    view_js = (ROOT/'explain_view.js').read_text(encoding='utf-8')
    if '</script' in view_js.lower():
        raise ValueError('explain_view.js must not contain a closing script tag')
    blob = json.dumps({'items': items}, ensure_ascii=False, separators=(',', ':'))
    blob = blob.replace('<', '\\u003c').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')
    return view_css, f'<script type="application/json" id="explain-data">{blob}</script>\n<script>\n{view_js}\n</script>\n'


def inject_view(page, items):
    """Add the 白話對照 view and its data to a reader page that has exactly one </style> and one </body>."""
    if page.count('</style>') != 1 or page.count('</body>') != 1:
        raise ValueError('Reader page must have exactly one </style> and one </body>')
    css, body = view_parts(items)
    return page.replace('</style>', css+'\n</style>').replace('</body>', body+'</body>')


# ---------------------------------------------------------------- authoring

def course_sources(course_dir):
    from editorial_content import load_editorial
    from reading_layer import load_reading_paragraphs
    editorial = load_editorial(course_dir)
    if editorial is None:
        raise ValueError('白話解說 needs published editorial notes (editorial_chapters.json) first')
    corrected = course_dir/'transcript.corrected.json'
    transcript = read_json(corrected)
    reading = load_reading_paragraphs(course_dir/'transcript.reading.json', transcript, digest(corrected))
    return editorial, transcript, reading


def lecturer_words(ids, transcript, reading):
    """The 閱讀稿 paragraphs that start inside this notes paragraph, else its corrected originals."""
    first, last = ids[0], ids[-1]
    said = [p for p in reading if first <= p['source_ids'][0] <= last]
    if said:
        lines = []
        for p in said:
            lines.append(p['text'])
            if p.get('text_zh'):
                lines.append('（中譯）' + p['text_zh'])
        return lines, '閱讀稿'
    return [''.join(transcript[i]['text'] for i in ids)], '校訂原話：本課沒有對得上的閱讀稿'


def split_parts(editorial, parts):
    chapters = editorial['chapters']
    parts = max(1, min(parts, len(chapters)))
    total = sum(len(p['text']) for c in chapters for p in c['paragraphs'])
    cuts, acc = [0], 0
    for k, chapter in enumerate(chapters):
        if len(cuts) < parts and k and acc >= total * len(cuts) / parts:
            cuts.append(k)
        acc += sum(len(p['text']) for p in chapter['paragraphs'])
    cuts.append(len(chapters))
    return [chapters[a:b] for a, b in zip(cuts, cuts[1:])]


def prep(course_dir, work, parts):
    editorial, transcript, reading = course_sources(course_dir)
    existing = {}
    path = course_dir/FILE
    if path.is_file():
        for item in read_json(path).get('items', []):
            existing[(item.get('first'), item.get('last'))] = item
    work.mkdir(parents=True, exist_ok=True)
    flat, report = 0, []
    groups = split_parts(editorial, parts)
    for n, chapters in enumerate(groups, 1):
        part = f'E{n}'
        items, seeded = [], []
        md = [f'# {editorial["title"]}（白話解說，第 {n}/{len(groups)} 部分）', '']
        for chapter in chapters:
            md += [f'## 章：{chapter["title"]}', f'（本章摘要，只供理解：{chapter["summary"]}）', '']
            for para in chapter['paragraphs']:
                key, ids = f'p{flat}', para['source_ids']
                old = existing.get((ids[0], ids[-1]))
                if old is None:
                    state = '新寫'
                elif old.get('notes_sha256') == notes_hash(para) and old.get('chapter') == chapter['title']:
                    state = '已是最新'
                else:
                    state = '需更新：講義在白話解說寫好後改過，請依新講義修改'
                items.append(dict(key=key, chapter=chapter['title'], heading=para['heading'], text=para['text'],
                                  first=ids[0], last=ids[-1], notes_sha256=notes_hash(para), state=state.split('：')[0]))
                # Unwritten sections are seeded empty, so the checker refuses the part until they are written.
                seeded.append(dict(key=key, heading=old['heading'], text=old['text']) if old is not None else
                              dict(key=key, heading=para['heading'], text=''))
                said, label = lecturer_words(ids, transcript, reading)
                md += [f'### [{key}] {para["heading"]}', '', f'【狀態】{state}', '',
                       '【講義原文（已審過，內容以此為準）】', para['text'], '', f'【老師這段怎麼講（{label}，只供理解）】',
                       *said, '']
                flat += 1
        atomic_json(work/f'{part}.src.json', dict(course_title=editorial['title'], part=part, items=items))
        (work/f'{part}.md').write_text('\n'.join(md), encoding='utf-8')
        out = work/f'{part}.out.json'
        fresh = not out.exists()
        if existing and fresh:
            atomic_json(out, dict(items=seeded))
        counts = defaultdict(int)
        for item in items:
            counts[item['state']] += 1
        report.append(f'{part}: {len(items)} sections ({", ".join(f"{k} {v}" for k, v in counts.items())}), '
                      f'{sum(len(i["text"]) for i in items)} chars of notes'
                      + ('; out file seeded from the current explanations' if existing and fresh else
                         '; kept the existing out file' if not fresh else ''))
    for line in report:
        print(line)
    print(f'Work folder: {work}')


ALLOWED = {('台', '臺'), ('只', '隻'), ('面', '麵'), ('制', '製'), ('了', '瞭'), ('干', '幹'), ('於', '於')}
NUM = re.compile(r'(?<![A-Za-z])\d+(?:[.,]\d+)*')
TERM = re.compile(r'[A-Za-z][A-Za-z0-9_\-+.]*[A-Za-z0-9+]|[A-Za-z]')
AUDIT = ['口述', '紅筆', 'ASR', 'ID ', '投影片p', '未聽音', '校訂層', '逐字稿']


def simplified(text):
    from traditional_chinese import traditional
    converted = traditional(text)
    if len(converted) != len(text):
        return []
    return sorted({(a, b) for a, b in zip(text, converted) if a != b and (a, b) not in ALLOWED})


def markdown_errors(text):
    """The reader's Markdown subset (notesHTML): #### subheadings, lists, > callouts, bold, code, tables."""
    errors, lines = [], text.split('\n')
    for k, line in enumerate(lines):
        if re.match(r'^#{1,3}\s', line) or re.match(r'^#{5,}', line):
            errors.append(f'line {k + 1}: only "#### " subheadings are allowed')
        if re.search(r'<[a-zA-Z/][^>]*>', line):
            errors.append(f'line {k + 1}: no HTML tags')
        if line.count('**') % 2:
            errors.append(f'line {k + 1}: unbalanced ** bold markers')
        if line.lstrip().startswith('|'):
            prev = lines[k - 1].lstrip() if k else ''
            if not prev.startswith('|') and not (k + 1 < len(lines) and re.match(r'^\s*\|[\s:|-]+\|\s*$', lines[k + 1])):
                errors.append(f'line {k + 1}: a table needs a header row followed by a |---|---| row')
            if not line.rstrip().endswith('|'):
                errors.append(f'line {k + 1}: table rows start and end with |')
        if re.match(r'^ {1}[-*\d]', line) or re.match(r'^ {3}[-*]', line):
            errors.append(f'line {k + 1}: nested list items are indented by exactly 2 spaces')
    groups, current = [], []
    for line in lines:
        if line.lstrip().startswith('|'):
            current.append(line)
        elif current:
            groups.append(current)
            current = []
    if current:
        groups.append(current)
    for group in groups:
        widths = {len(row.strip().strip('|').split('|')) for row in group}
        if len(widths) > 1:
            errors.append(f'table starting {group[0][:30]!r}: rows have different column counts {sorted(widths)}')
    if '\n\n\n' in text:
        errors.append('use one blank line between blocks, not two')
    return errors


def check_part(work, part):
    """(summary line, errors, warnings) for one written part against the notes it explains."""
    src = read_json(work/f'{part}.src.json')
    try:
        out = json.loads((work/f'{part}.out.json').read_text(encoding='utf-8'))
    except Exception as exc:  # noqa: BLE001
        return f'{part}: unreadable', [f'cannot read {part}.out.json: {exc}'], []
    errors, warnings = [], []
    old = {i['key']: i for i in src['items']}
    items = out.get('items') if isinstance(out, dict) else None
    if not isinstance(items, list):
        return f'{part}: no items', ['top level must be {"items": [...]}'], []
    keys = [i.get('key') for i in items]
    if keys != [i['key'] for i in src['items']]:
        missing = [k for k in old if k not in keys]
        extra = [k for k in keys if k not in old]
        errors.append(f'keys must be exactly the input keys in order; missing {missing[:10]}, extra {extra[:10]}')
    for item in items:
        key = item.get('key')
        if key not in old:
            continue
        o = old[key]
        heading, text = item.get('heading', ''), item.get('text', '')
        if not isinstance(text, str) or not text.strip():
            errors.append(f'{key}: empty text')
            continue
        if not isinstance(heading, str) or not heading.strip() or '\n' in heading:
            errors.append(f'{key}: heading must be one non-empty line')
            heading = ''
        if re.search(r'[（(]p\d+[）)]', heading):
            warnings.append(f'{key}: heading still carries a slide page number')
        errors += [f'{key}: {e}' for e in markdown_errors(text)]
        for label, value in (('heading', heading), ('text', text)):
            s = simplified(value)
            if s:
                warnings.append(f'{key}: simplified characters in {label} {s}; ignore if correct Traditional')
        old_text = o['heading'] + '\n' + o['text']
        new_text = heading + '\n' + text
        pages = set(re.findall(r'p(\d+)', old_text))
        lost_nums = sorted({n for n in NUM.findall(old_text)} - {n for n in NUM.findall(new_text)} - pages,
                           key=lambda n: old_text.find(n))
        if lost_nums:
            warnings.append(f'{key}: numbers in the notes not in yours: {lost_nums[:12]} '
                            '(fine only if they were slide pages, IDs or audit notes)')
        new_terms = {t.lower() for t in TERM.findall(new_text)}
        lost_terms = sorted({t for t in TERM.findall(old_text)
                             if t.lower() not in new_terms and len(t) > 1 and not re.fullmatch(r'p\d+', t)},
                            key=lambda t: old_text.find(t))
        if lost_terms:
            warnings.append(f'{key}: English terms in the notes not in yours: {lost_terms[:15]}')
        for label in ('整理補充', '考古題'):
            if label in o['text'] and label not in text:
                errors.append(f'{key}: the notes have {label}; keep that content labelled {label}')
        if not re.sub(r'^(?:>.*\n|\s*\n)+', '', text.lstrip()).startswith('這段在講'):
            warnings.append(f'{key}: does not open with 這段在講：… (after any leading callouts)')
        left = [a for a in AUDIT if a in text]
        if left:
            warnings.append(f'{key}: audit wording left in the main text: {left}')
        ratio = len(text) / max(1, len(o['text']))
        if ratio < 0.6:
            warnings.append(f'{key}: much shorter than the notes ({len(text)} vs {len(o["text"])} chars); content dropped?')
        if ratio > 4.0:
            warnings.append(f'{key}: much longer than the notes ({len(text)} vs {len(o["text"])} chars); content added?')
    summary = (f'{part}: {len(items)} items, {sum(len(i.get("text", "")) for i in items)} chars '
               f'(notes {sum(len(i["text"]) for i in src["items"])}), {len(errors)} errors, {len(warnings)} warnings')
    return summary, errors, warnings


def parts_in(work):
    parts = sorted((p.name[:-len('.src.json')] for p in work.glob('E*.src.json')), key=lambda p: int(p[1:]))
    if not parts:
        raise ValueError(f'No parts in {work}; run explanation_layer.py prep first')
    return parts


def render(work):
    items, chapters = [], {}
    for part in parts_in(work):
        for item in read_json(work/f'{part}.src.json')['items']:
            chapters[item['key']] = item['chapter']
        out = work/f'{part}.out.json'
        if out.is_file():
            items += [dict(i, part=part) for i in json.loads(out.read_text(encoding='utf-8'))['items']]
    items.sort(key=lambda i: int(i['key'][1:]))
    gloss_re = re.compile(r'([A-Za-z][A-Za-z0-9+./\- ]{0,40}[A-Za-z0-9+)])\s*（([^（）\n]{1,24})）')
    full, compact, glosses, chapter = ['# 全部白話解說（依序）', ''], ['# 白話解說地圖', ''], defaultdict(set), None
    for item in items:
        if chapters[item['key']] != chapter:
            chapter = chapters[item['key']]
            full += [f'## 章：{chapter}', '']
            compact += [f'## 章：{chapter}', '']
        text = item['text']
        full += [f'### [{item["key"]}｜{item["part"]}] {item["heading"]}', '', text, '']
        lead = next((line for line in text.split('\n') if line.startswith('這段在講')), text.split('\n')[0])
        takeaway = next((line for line in text.split('\n') if line.startswith('**一句話記住**')), '')
        terms = sorted({f'{m[1].strip()}（{m[2]}）' for m in gloss_re.finditer(text)})
        for m in gloss_re.finditer(text):
            glosses[m[1].strip().lower()].add((m[2], item['key']))
        compact += [f'- [{item["key"]}] **{item["heading"]}**', f'  - {lead}']
        if takeaway:
            compact.append(f'  - {takeaway}')
        if terms:
            compact.append('  - 名詞：' + '、'.join(terms))
    compact += ['', '## 同一名詞在不同段的中文說法不同（請檢查是否該統一）', '']
    for term, pairs in sorted(glosses.items()):
        forms = defaultdict(list)
        for gloss, key in pairs:
            forms[gloss].append(key)
        if len(forms) > 1:
            compact.append(f'- {term}：' + '；'.join(
                f'「{g}」({", ".join(sorted(ks, key=lambda k: int(k[1:])))})' for g, ks in sorted(forms.items())))
    (work/'ALL.md').write_text('\n'.join(full), encoding='utf-8')
    (work/'MAP.md').write_text('\n'.join(compact), encoding='utf-8')
    print(f'{len(items)} sections; {sum(len(i["text"]) for i in items)} chars -> {work/"ALL.md"}, {work/"MAP.md"}')


def build(course_dir, work):
    editorial, _, _ = course_sources(course_dir)
    paras = notes_paragraphs(editorial)
    items, src = [], {}
    for part in parts_in(work):
        summary, errors, _ = check_part(work, part)
        if errors:
            raise ValueError(f'{summary}; fix it first (explanation_layer.py check {part})')
        for item in read_json(work/f'{part}.src.json')['items']:
            src[item['key']] = item
        items += read_json(work/f'{part}.out.json')['items']
    items.sort(key=lambda i: int(i['key'][1:]))
    if [i['key'] for i in items] != [f'p{k}' for k in range(len(paras))]:
        raise ValueError('The parts must hold one explanation per notes paragraph, p0 to p'
                         f'{len(paras) - 1}; the notes changed since prep? Run prep again')
    out = []
    for k, (item, (title, para)) in enumerate(zip(items, paras)):
        seen = src[item['key']]
        if (seen['first'], seen['last'], seen['chapter'], seen['notes_sha256']) != (
                para['source_ids'][0], para['source_ids'][-1], title, notes_hash(para)):
            raise ValueError(f'p{k}: the notes changed after prep; run prep again and update this explanation')
        out.append(dict(key=item['key'], first=para['source_ids'][0], last=para['source_ids'][-1], chapter=title,
                        heading=item['heading'].strip(), text=item['text'].strip(), notes_sha256=notes_hash(para)))
    atomic_json(course_dir/FILE, dict(schema=1, kind=KIND, note=NOTE, items=out))
    print(f'Wrote {course_dir/FILE}: {len(out)} explanations, {sum(len(i["text"]) for i in out)} chars. '
          'Rebuild the reader (editorial_publish.py or build_reader.py) to show them.')


def status(course_dir):
    editorial, _, _ = course_sources(course_dir)
    paras = notes_paragraphs(editorial)
    path = course_dir/FILE
    if not path.is_file():
        print(f'No {FILE} yet: {len(paras)} notes paragraphs to explain.')
        return 1
    stale = compare(read_json(path), editorial)
    print(f'{len(paras)} notes paragraphs, {len(paras) - len(stale)} explanations current'
          + (f', {len(stale)} outdated: {", ".join(stale)}' if stale else '.'))
    return 1 if stale else 0


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=['prep', 'check', 'render', 'build', 'status'])
    parser.add_argument('part', nargs='?', help='check: the part to check, e.g. E2 (default: every part)')
    parser.add_argument('--course', type=Path, required=True, help='Course JSON manifest, e.g. output/jobs/<id>/course.local.json')
    parser.add_argument('--work', type=Path, help='Work folder (default: data/explain-work/<course id>)')
    parser.add_argument('--parts', type=int, default=4, help='prep: number of writer parts, split at chapter edges')
    args = parser.parse_args(argv)
    from course_config import load_course
    try:
        course = load_course(args.course)
        work = (args.work or ROOT/'data/explain-work'/course.id).resolve()
        course_dir = course.course_dir
        if args.command == 'prep':
            prep(course_dir, work, args.parts)
        elif args.command == 'check':
            failed = False
            for part in [args.part] if args.part else parts_in(work):
                summary, errors, warnings = check_part(work, part)
                print(summary)
                for e in errors[:60]:
                    print('ERROR', e)
                for w in warnings[:80]:
                    print('WARN ', w)
                failed |= bool(errors)
            return 1 if failed else 0
        elif args.command == 'render':
            render(work)
        elif args.command == 'build':
            build(course_dir, work)
        else:
            return status(course_dir)
    except (ValueError, OSError, KeyError) as error:
        parser.error(str(error))
    return 0


if __name__ == '__main__':
    sys.exit(main())
