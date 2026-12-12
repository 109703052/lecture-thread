"""Discover published courses in the project's bounded, conventional locations.

No recursive walk, model calls or writes. A published HTML page is a readiness
marker, not a claim that every data layer is valid; CourseQueries validates them.
"""
import json
import logging
import os
from pathlib import Path
import re

from course_config import load_course
from course_query import RegisteredCourse, TRANSCRIPT_ORIGINS

log = logging.getLogger('lecturethread.mcp')
EXCLUDED = {'test', 'tests', 'testing', 'fixture', 'fixtures', 'smoke', 'tmp', 'temp',
            'temporary', 'cache', 'caches', 'backup', 'backups', 'draft', 'drafts', '暫存', '備份', '測試'}


def _excluded(path):
    return any(part.startswith('.') or EXCLUDED.intersection(re.split(r'[-_.\s]+', part.casefold()))
               for part in path.parts)


def _safe(path, root):
    """Reject links/redirects and excluded components even when the target is inside root."""
    path = Path(path)
    try:
        relative = path.relative_to(root)
        return not _excluded(relative) and path.resolve(strict=True) == path
    except (OSError, ValueError, RuntimeError):
        return False


def discover_courses(project_root, excluded_ids=()):
    root = Path(project_root).resolve(strict=True)
    excluded_ids = set(excluded_ids)
    candidates = [root / 'course.local.json']
    manifests = root / 'courses'
    if _safe(manifests, root) and manifests.is_dir():
        candidates.extend(sorted(manifests.glob('*.json')))
    jobs = root / 'output/jobs'
    if _safe(jobs, root) and jobs.is_dir():
        for job in sorted(jobs.iterdir()):
            if not _safe(job, root) or not job.is_dir():
                continue
            # A reader-specific manifest is authoritative; never fall back if it is invalid.
            preferred = job / 'course.reader.json'
            candidates.append(preferred if preferred.exists() or preferred.is_symlink()
                              else job / 'course.local.json')
    courses, directories = {}, set()
    for manifest in candidates:
        if not manifest.exists() and not manifest.is_symlink():
            continue
        if not _safe(manifest, root):
            log.warning('Skipping unsafe/excluded course manifest: %s', manifest)
            continue
        try:
            data = manifest.read_bytes()
            doc = json.loads(data.decode('utf-8-sig'))
            config = load_course(manifest)
            # Check lexical paths as well as resolved config paths to detect redirects.
            paths = [manifest.parent / doc['course_dir'], manifest.parent / doc['web_root']]
            # Normalize .. without following links; _safe still detects symlink ancestors.
            paths = [Path(os.path.abspath(p)) for p in paths]
            if (paths != [config.course_dir, config.web_root]
                    or not all(_safe(p, root) for p in paths)):
                raise ValueError('course and web roots must stay inside the project without redirects')
            html = Path(os.path.abspath(paths[1] / doc.get('output_html', 'index.html')))
            if not _safe(html, root) or not html.is_file():
                raise ValueError('published reader HTML is missing or excluded')
            raw = config.course_dir / 'transcript.json'
            if not _safe(raw, root) or not raw.is_file():
                raise ValueError('original transcript is missing or excluded')
            if config.id in excluded_ids:
                continue
            if config.id in courses:
                raise ValueError('duplicate course id')
            if config.course_dir in directories:
                raise ValueError('duplicate course directory')
            origin = doc.get('raw_transcript_origin', 'unknown')
            if origin not in TRANSCRIPT_ORIGINS:
                raise ValueError('invalid raw_transcript_origin')
            courses[config.id] = RegisteredCourse(config, origin, data)
            directories.add(config.course_dir)
        except (OSError, ValueError, TypeError, KeyError, RuntimeError) as error:
            log.warning('Skipping unpublished/invalid course %s: %s', manifest, error)
    return courses
