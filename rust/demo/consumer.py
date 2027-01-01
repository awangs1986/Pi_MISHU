"""Synthetic caller. Host state is external to replaceable rule processes."""
import hashlib
import os
import selectors
import signal
import subprocess
import time
from types import MappingProxyType


def digest(path):
    with open(path, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def invoke(path, expected, message):
    """Fail closed on mismatch, process errors, excess output, and timeout."""
    if len(message.encode()) > 4095 or digest(path) != expected:
        return None
    proc = subprocess.Popen([path], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, env={}, start_new_session=True)
    completed = False
    try:
        proc.stdin.write((message + '\n').encode())
        proc.stdin.close()
        selector = selectors.DefaultSelector()
        selector.register(proc.stdout, selectors.EVENT_READ)
        output = bytearray()
        deadline = time.monotonic() + 1
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0 or not selector.select(remaining):
                return None
            chunk = os.read(proc.stdout.fileno(), 1025 - len(output))
            if not chunk:
                break
            output.extend(chunk)
            if len(output) > 1024:
                return None
        if proc.wait(timeout=max(0.01, deadline - time.monotonic())) != 0:
            return None
        result = output.decode('utf-8', errors='strict').removesuffix('\n')
        completed = True
        return result
    finally:
        if not completed:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        if proc.poll() is None:
            proc.wait()
        proc.stdout.close()


class Host:
    def __init__(self):
        self.requests = {}
        self.rows = [('a', '载酒江湖', True)]
        self.facts = {'a': '已完成接口检查。'}
        self.authority = [True] * 6
        self.epoch = 1
        self.reads = 0
        self.attempts = 0
        self.receipt = None


class Consumer:
    def __init__(self, host, manifest):
        self.host = host
        self.manifest = MappingProxyType(dict(manifest))
        self.active = None
        self.previous = None

    def call(self, path, expected, message):
        try:
            return invoke(path, expected, message)
        except (OSError, UnicodeError, subprocess.SubprocessError, ValueError):
            return None

    def install(self, path, version):
        expected = self.manifest.get(version)
        if not expected:
            return False
        reply = self.call(path, expected, 'hello')
        if reply != f'mishu-rules\t1\t{version}\tinquiry':
            return False
        self.previous = self.active
        self.active = (path, expected)
        return True

    def query(self, identity, question, before_read=None):
        host = self.host
        if identity in host.requests:
            return 'replay' if host.requests[identity] == question else 'conflict'
        host.requests[identity] = question
        if not self.active or not all(host.authority) or any('\t' in x or '\n' in x for x in (question, identity)):
            return 'denied'
        initial = (tuple(host.authority), host.epoch, tuple(host.rows))
        fields = ['query', *('1' if v else '0' for v in host.authority), question]
        for ident, title, selected in host.rows:
            if any('\t' in value or '\n' in value for value in (ident, title)):
                return 'denied'
            fields.extend((ident, title, '1' if selected else '0'))
        message = '\t'.join(fields)
        if len(message.encode()) > 4095:
            return 'denied'
        reply = self.call(*self.active, message)
        if reply is None:
            self.active, self.previous = self.previous, None
            return 'denied'
        parts = reply.split('\t')
        if parts == ['clarify']:
            return 'clarify'
        if len(parts) != 2 or parts[0] != 'read':
            self.active, self.previous = self.previous, None
            return 'denied'
        if before_read:
            before_read(host)
        if initial != (tuple(host.authority), host.epoch, tuple(host.rows)) or not all(host.authority):
            return 'denied'
        matches = [row for row in host.rows if row[0] == parts[1] and row[2]]
        if len(matches) != 1 or parts[1] not in host.facts:
            return 'denied'
        host.reads += 1
        return host.facts[parts[1]]
