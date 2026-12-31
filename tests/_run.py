r"""How run_all.py starts a test file: the same file, with one thing made cheaper. plistlib.loads parses the same bytes only once per process
(a project's controller profiles are read hundreds of times in one test); every call still gets its own copy of the result.
Run:  py -3 -I -X utf8 _run.py test_file.py"""
import pickle
import plistlib
import runpy
import sys

_seen, _loads = {}, plistlib.loads


def loads_once(data, *a, **kw):
    if a or kw or not isinstance(data, (bytes, bytearray)):
        return _loads(data, *a, **kw)
    data = bytes(data)
    if data not in _seen:
        _seen[data] = pickle.dumps(_loads(data), -1)       # (a parse error is raised here and nothing is kept)
    return pickle.loads(_seen[data])


plistlib.loads = loads_once
sys.argv = sys.argv[1:]
runpy.run_path(sys.argv[0], run_name="__main__")
