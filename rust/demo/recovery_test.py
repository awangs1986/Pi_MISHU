"""Synthetic Host persists across consumer reconstruction; no real accounts or dispatch."""
import os
import shutil
import stat
import sys
import tempfile
from consumer import Consumer, Host, digest

a, b = sys.argv[1:]
# Values are fixed from original build outputs before any candidate is installed.
manifest = {'0.1.0': digest(a), '0.2.0': digest(b)}
with tempfile.TemporaryDirectory() as temp:
    candidate = os.path.join(temp, 'candidate')
    shutil.copyfile(a, candidate); os.chmod(candidate, 0o700)
    scripts = {}
    for name, body in [('exit', 'exit 2'), ('version', "printf 'mishu-rules\\t1\\twrong\\tinquiry\\n'"), ('huge', 'head -c 20000 /dev/zero'), ('timeout', 'sleep 3'), ('malformed', "printf 'invalid\\n'")]:
        path = os.path.join(temp, name)
        with open(path, 'w') as f:
            f.write('#!/bin/sh\n' + body + '\n')
        os.chmod(path, stat.S_IRWXU)
        scripts[name] = path
        manifest[name] = digest(path)
    env_path = os.path.join(temp, 'envclean')
    with open(env_path, 'w') as f:
        f.write("#!/bin/sh\nif [ -n \"${MISHU_TEST_SECRET+x}\" ]; then exit 3; fi\nprintf 'mishu-rules\\t1\\tenvclean\\tinquiry\\n'\n")
    os.chmod(env_path, stat.S_IRWXU)
    manifest['envclean'] = digest(env_path)
    runtime = os.path.join(temp, 'runtime')
    with open(runtime, 'w') as f:
        f.write("#!/bin/sh\nread input\nif [ \"$input\" = hello ]; then printf 'mishu-rules\\t1\\truntime\\tinquiry\\n'; else exit 5; fi\n")
    os.chmod(runtime, stat.S_IRWXU)
    manifest['runtime'] = digest(runtime)
    host = Host()
    c = Consumer(host, manifest)
    assert c.install(candidate, '0.1.0')
    assert c.query('original', '载酒江湖进展') == '已完成接口检查。'
    host.attempts = 1
    host.receipt = 'uncertain'
    host.authority[3] = False
    # Restart and rollback use the same trusted Host state, not rules state.
    c = Consumer(host, manifest)
    assert c.install(candidate, '0.1.0')
    assert c.query('original', '载酒江湖进展') == 'replay'
    assert c.query('new', '载酒江湖进展') == 'denied'
    assert (host.reads, host.attempts, host.receipt) == (1, 1, 'uncertain')
    # Replacing the installed file must not execute it.
    host.authority[3] = True
    shutil.copyfile(b, candidate); os.chmod(candidate, 0o700)
    assert c.query('tampered', '载酒江湖进展') == 'denied'
    assert not c.install(candidate, '0.1.0')
    assert host.reads == 1
    assert c.install(b, '0.2.0')
    # Candidate failures preserve B; synthetic scripts have trusted digest entries
    # exclusively to exercise protocol and process error handling.
    for name, path in scripts.items():
        assert not c.install(path, name)
        assert c.query('after-' + name, '载酒江湖进展呢') == '已完成接口检查。'
    assert c.install(runtime, 'runtime')
    assert c.query('runtime-failure', '载酒江湖进展呢') == 'denied'
    assert c.query('restored-b', '载酒江湖进展呢') == '已完成接口检查。'
    assert c.install(env_path, 'envclean')  # The parent's synthetic secret was not inherited.
    assert c.install(b, '0.2.0')
    assert c.query('oversized', 'x' * 9000) == 'denied'
    assert c.query('still-b', '载酒江湖进展呢') == '已完成接口检查。'
    import subprocess
    assert subprocess.run([b], input='x' * 9000 + '\n', text=True, capture_output=True, check=True).stdout == 'error\n'
    print('reconstruction, receipts, tampering, limits and process failures passed')
