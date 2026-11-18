# Sandbox harness shared by the browser worker (public/sandbox/worker.js)
# and the model-comparison script (scripts/eval-models.ts).
import sys, io, os, builtins, runpy, json, shutil, traceback, time

WORKDIR = "/sandbox/run"
BLOCKED = ["js", "pyodide_js", "pyodide", "pyodide.http", "pyodide.ffi", "pyodide.code", "pyodide.webloop", "micropip"]
_MISSING = object()

class _Out(io.TextIOBase):
    def __init__(self, limit):
        self.buf = []
        self.n = 0
        self.limit = limit
        self.truncated = False
    def writable(self):
        return True
    def write(self, s):
        s = str(s)
        if self.n < self.limit:
            take = s[: self.limit - self.n]
            self.buf.append(take)
            self.n += len(take)
            if len(take) < len(s):
                self.truncated = True
        else:
            self.truncated = True
        return len(s)
    def flush(self):
        pass
    def getvalue(self):
        return "".join(self.buf) + ("\n[output truncated]" if self.truncated else "")

class _Stdin(io.TextIOBase):
    def __init__(self, take):
        self._take = take
    def readable(self):
        return True
    def readline(self, *a):
        v = self._take("")
        return v + "\n"
    def read(self, *a):
        return self.readline()

def _describe(e, files):
    t = type(e).__name__
    msg = str(e)
    line = None
    fname = None
    if isinstance(e, SyntaxError):
        line = e.lineno
        fname = os.path.basename(e.filename) if e.filename else None
        msg = e.msg or msg
    tb = e.__traceback__
    while tb is not None:
        f = tb.tb_frame.f_code.co_filename
        if f.startswith(WORKDIR):
            line = tb.tb_lineno
            fname = os.path.relpath(f, WORKDIR)
        tb = tb.tb_next
    if fname is not None and fname not in files:
        fname = None
    return {"type": t, "message": msg[:500], "line": line, "file": fname}

def run_student(payload_json):
    p = json.loads(payload_json)
    files, entry, inputs = p["files"], p["entry"], list(p["inputs"])
    if os.path.exists(WORKDIR):
        shutil.rmtree(WORKDIR)
    os.makedirs(WORKDIR)
    for name, src in files.items():
        path = os.path.join(WORKDIR, name)
        d = os.path.dirname(path)
        if d:
            os.makedirs(d, exist_ok=True)
        with open(path, "w") as fh:
            fh.write(src)
    mods = {os.path.splitext(n)[0].replace("/", ".") for n in files}
    for m in list(sys.modules):
        if m in mods or m.split(".")[0] in mods:
            del sys.modules[m]

    out = _Out(100000)
    err = _Out(20000)
    state = {"ran_out": False}

    def fake_input(prompt=""):
        out.write(str(prompt))
        if not inputs:
            state["ran_out"] = True
            raise EOFError("EOF when reading a line")
        v = inputs.pop(0)
        out.write(v + "\n")
        return v

    saved = (sys.stdout, sys.stderr, sys.stdin, builtins.input, os.getcwd(), list(sys.path), list(sys.argv))
    saved_mods = {k: sys.modules.get(k, _MISSING) for k in BLOCKED}
    exc = None
    start = time.time()
    try:
        sys.stdout, sys.stderr = out, err
        sys.stdin = _Stdin(fake_input)
        builtins.input = fake_input
        os.chdir(WORKDIR)
        sys.path.insert(0, WORKDIR)
        sys.argv = [entry]
        for k in BLOCKED:
            sys.modules[k] = None  # best-effort network/JS block: import raises ImportError
        runpy.run_path(os.path.join(WORKDIR, entry), run_name="__main__")
    except SystemExit as e:
        if e.code not in (None, 0) and not isinstance(e.code, int):
            err.write(str(e.code) + "\n")
    except BaseException as e:
        exc = _describe(e, files)
        try:
            err.write("".join(traceback.format_exception(type(e), e, e.__traceback__)[-3:]))
        except Exception:
            pass
    finally:
        sys.stdout, sys.stderr, sys.stdin, builtins.input = saved[0], saved[1], saved[2], saved[3]
        os.chdir(saved[4])
        sys.path[:] = saved[5]
        sys.argv[:] = saved[6]
        for k, v in saved_mods.items():
            if v is _MISSING:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v
    note = "Program asked for more input than the test provides." if state["ran_out"] else None
    return json.dumps({
        "stdout": out.getvalue(),
        "stderr": err.getvalue(),
        "exception": exc,
        "note": note,
        "duration_ms": int((time.time() - start) * 1000),
    })
