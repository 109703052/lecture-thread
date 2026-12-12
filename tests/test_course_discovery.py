"""Automatic discovery admits published courses, not arbitrary workspace artifacts."""
import json
import os

import pytest

from course_discovery import discover_courses
from course_query import CourseQueries
from test_course_query import synthetic_course, write_json, _junction, workspace  # noqa: F401


def published(root, course_id='lecture', filename='course.local.json'):
    original = synthetic_course(root, course_id)
    target = root / filename
    original.rename(target)
    (root / 'web/index.html').write_text('<html>Published</html>', encoding='utf-8')
    return target


def test_discovers_root_catalog_and_jobs_and_prefers_reader(workspace):
    published(workspace, 'root')
    published(workspace / 'courses', 'catalog', 'catalog.json')
    job = workspace / 'output/jobs/memory'
    local = published(job, 'old')
    doc = json.loads(local.read_text(encoding='utf-8'))
    doc.update(id='memory', title='Memory reader', raw_transcript_origin='asr')
    write_json(job / 'course.reader.json', doc)
    courses = discover_courses(workspace)
    assert set(courses) == {'root', 'catalog', 'memory'}
    assert courses['memory'].origin == 'asr'
    assert courses['root'].origin == 'unknown'
    assert CourseQueries(courses).search_course('memory', 'queue')['data']['results']
    assert set(discover_courses(workspace, ['root', 'memory'])) == {'catalog'}


@pytest.mark.parametrize('name', ['pipeline-smoke-01', 'test-course', 'fixtures', 'tmp', 'temp',
                                 'backup-20261030', 'draft', '.hidden', 'cache'])
def test_excluded_jobs_are_not_discovered(workspace, name):
    published(workspace / 'output/jobs' / name)
    assert discover_courses(workspace) == {}


def test_does_not_recurse_into_backups_or_arbitrary_directories(workspace):
    published(workspace / 'output/jobs/real/backups/old', 'backup')
    published(workspace / 'data/tmp/fixture', 'fixture')
    published(workspace / 'output/batches/fixture', 'batch')
    assert discover_courses(workspace) == {}


@pytest.mark.parametrize('missing', ['web/index.html', 'web/course/transcript.json'])
def test_unpublished_course_is_skipped(workspace, missing):
    published(workspace)
    (workspace / missing).unlink()
    assert discover_courses(workspace) == {}


def test_invalid_reader_does_not_fall_back_and_other_courses_survive(workspace):
    job = workspace / 'output/jobs/memory'
    published(job)
    (job / 'course.reader.json').write_text('{broken', encoding='utf-8')
    published(workspace, 'good')
    assert set(discover_courses(workspace)) == {'good'}


def test_duplicate_ids_and_directory_aliases_do_not_create_extra_courses(workspace):
    published(workspace, 'same')
    published(workspace / 'output/jobs/other', 'same')
    alias = json.loads((workspace / 'course.local.json').read_text(encoding='utf-8'))
    alias.update(id='alias', course_dir='../web/course', web_root='../web', media='../web/media.wav')
    write_json(workspace / 'courses/alias.json', alias)
    assert set(discover_courses(workspace)) == {'same'}


@pytest.mark.parametrize('link_kind', ['job', 'course', 'web', 'jobs'])
def test_junctions_are_excluded_even_to_other_workspace_locations(workspace, link_kind):
    job = workspace / 'output/jobs/memory'
    published(job)
    links = {'job': job, 'course': job / 'web/course', 'web': job / 'web', 'jobs': workspace / 'output/jobs'}
    link = links[link_kind]
    saved = workspace / 'elsewhere'
    link.rename(saved)
    _junction(link, saved)
    try:
        assert discover_courses(workspace) == {}
    finally:
        os.rmdir(link)
        saved.rename(link)


def test_manifest_cannot_point_outside_project(workspace):
    project = workspace / 'project'
    manifest = published(project)
    outside = workspace / 'external'
    published(outside, 'external')
    doc = json.loads(manifest.read_text(encoding='utf-8'))
    doc.update(course_dir='../external/web/course', web_root='../external/web', media='../external/web/media.wav')
    write_json(manifest, doc)
    assert discover_courses(project) == {}


def test_corrupt_layer_remains_visible_as_error(workspace):
    published(workspace)
    (workspace / 'web/course/transcript.json').write_text('broken', encoding='utf-8')
    courses = discover_courses(workspace)
    assert set(courses) == {'lecture'}
    row = CourseQueries(courses).list_courses()['data']['courses'][0]
    assert row['layers']['raw_transcript']['status'] == 'invalid'
