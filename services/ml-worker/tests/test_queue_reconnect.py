from adapterlab_worker import queue
from redis.exceptions import TimeoutError as RedisTimeoutError


class _FakeRedis:
    def __init__(self, failures: int) -> None:
        self.failures = failures
        self.closed = False

    def close(self) -> None:
        self.closed = True

    def xgroup_create(self, *args, **kwargs) -> None:
        if self.failures > 0:
            self.failures -= 1
            raise RedisTimeoutError("Timeout reading from socket")


def test_reconnect_redis_retries_until_consumer_group_ready(monkeypatch) -> None:
    attempts: list[_FakeRedis] = []

    def fake_client(_url: str) -> _FakeRedis:
        client = _FakeRedis(failures=1 if not attempts else 0)
        attempts.append(client)
        return client

    monkeypatch.setattr(queue, "_redis_client", fake_client)
    monkeypatch.setattr(queue.time, "sleep", lambda _seconds: None)

    client = queue.reconnect_redis("redis://127.0.0.1:6379/0")

    assert len(attempts) == 2
    assert attempts[0].closed is True
    assert client is attempts[1]
    assert client.closed is False
