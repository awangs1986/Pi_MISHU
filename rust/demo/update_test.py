import sys
from consumer import Consumer, Host, digest

a, b = sys.argv[1:]
manifest = {'0.1.0': digest(a), '0.2.0': digest(b)}
assert manifest['0.1.0'] != manifest['0.2.0']
host = Host()
c = Consumer(host, manifest)
assert c.install(a, '0.1.0')
assert c.query('1', '载酒江湖进展') == '已完成接口检查。'
assert c.query('2', '载酒江湖进展呢') == 'clarify'
assert c.install(b, '0.2.0')
assert c.query('3', '载酒江湖进展') == '已完成接口检查。'
assert c.query('4', '载酒江湖进展呢') == '已完成接口检查。'
assert c.query('4', '载酒江湖进展呢') == 'replay'
assert c.query('4', '载酒江湖进展') == 'conflict'
host.rows.append(('b', '载酒江湖', False))
assert c.query('5', '载酒江湖进展呢') == 'clarify'
host.rows.pop()
assert c.query('6', '载酒江湖进展呢', lambda h: h.authority.__setitem__(3, False)) == 'denied'
assert c.install(a, '0.1.0')
assert c.query('7', '载酒江湖进展') == 'denied'
host.authority[3] = True
assert c.query('8', '载酒江湖进展呢') == 'clarify'
assert host.reads == 3
for flag in range(6):
    denied = Host()
    caller = Consumer(denied, manifest)
    assert caller.install(b, '0.2.0')
    denied.authority[flag] = False
    assert caller.query(f'denied-{flag}', '载酒江湖进展呢') == 'denied'
    assert denied.reads == 0
readded = Host()
caller = Consumer(readded, manifest)
assert caller.install(b, '0.2.0')
assert caller.query('epoch', '载酒江湖进展呢', lambda h: setattr(h, 'epoch', h.epoch + 1)) == 'denied'
assert readded.reads == 0
unselected = Host()
unselected.rows[0] = ('a', '载酒江湖', False)
caller = Consumer(unselected, manifest)
assert caller.install(b, '0.2.0')
assert caller.query('unselected', '载酒江湖进展呢') == 'clarify'
assert unselected.reads == 0
print('A→B→A, authority, ambiguity, epoch, replay passed', *manifest.values())
