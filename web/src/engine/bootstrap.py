"""JS-facing adapters over bibooks.web: JSON text in and out, bytes for files."""

import msgspec

from bibooks import web


def _strings(raw):
    return msgspec.json.decode(raw, type=list[str])


def _pairs(raw):
    return msgspec.json.decode(raw, type=list[web.PairDTO])


def _text(value):
    return msgspec.json.encode(value).decode()


def _buffer(value):
    return value.to_bytes() if hasattr(value, "to_bytes") else value


def _project(raw):
    return web.load_project_json(_buffer(raw))


def extract(path, language):
    return _text(web.extract_file(path, language))


def extract_book(path, language):
    return _text(web.extract_book(path, language))


def clean(sentences_json, skip_start, skip_end, drop_regex):
    cleaned = web.clean_sentences(
        _strings(sentences_json), int(skip_start), int(skip_end), drop_regex
    )
    return _text(cleaned)


def overlaps(source_json, target_json, max_size):
    texts = web.overlaps(_strings(source_json), _strings(target_json), int(max_size))
    return _text(texts)


def align(source_json, target_json, overlaps_json, embeddings, dim, max_size):
    pairs = web.align(
        _strings(source_json),
        _strings(target_json),
        _strings(overlaps_json),
        _buffer(embeddings),
        int(dim),
        int(max_size),
    )
    return _text(pairs)


def build_epub(pairs_json, source_json, request_json):
    request = msgspec.json.decode(request_json, type=web.BookRequest)
    return web.build_epub(_pairs(pairs_json), _strings(source_json), request)


def alignment_json(pairs_json):
    return web.alignment_json_bytes(_pairs(pairs_json))


def summary(pairs_json):
    return _text(web.summary(_pairs(pairs_json)))


def save_project(metadata_json, source_json, target_json, pairs_json, settings_json):
    project = web.project_from_state(
        msgspec.json.decode(metadata_json, type=web.ProjectMetadata),
        msgspec.json.decode(source_json, type=web.ProjectSide),
        msgspec.json.decode(target_json, type=web.ProjectSide),
        _pairs(pairs_json),
        msgspec.json.decode(settings_json, type=web.ProjectSettings),
    )
    return web.dump_project_json(project)


def open_project(project_bytes):
    return _text(_project(project_bytes))


def project_pairs(project_bytes):
    return _text(web.project_pairs(_project(project_bytes)))


def build_project_epub(project_bytes):
    return web.build_project_epub(_project(project_bytes))
