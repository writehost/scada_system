"""Remove only acceptance runtimes authenticated by the private test master key."""
import hashlib
import hmac
import json
import re
import subprocess
import sys

cfg = json.load(open(sys.argv[1], encoding="utf-8"))
assert re.fullmatch(r"sf_test_[0-9a-f]{8}", cfg["database"])
def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()
ids = docker("ps", "-aq", "--filter", "label=io.scada.flow.runtime=1").split()
removed = 0
for container_id in ids:
    item = json.loads(docker("inspect", container_id))[0]
    env = dict(value.split("=", 1) for value in item["Config"]["Env"] if "=" in value)
    project, environment = env.get("FLOW_PROJECT_ID", ""), env.get("FLOW_ENVIRONMENT", "")
    if not re.fullmatch(r"[0-9a-f-]{36}", project) or environment not in ("dev", "staging", "production"):
        continue
    scope = project + "-" + environment
    expected = hmac.new(cfg["flowSecret"].encode(), scope.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, env.get("FLOW_RUNTIME_KEY", "")):
        continue
    assert item["Name"] == "/scada-flow-" + scope
    docker("rm", "-f", container_id)
    volume, network = "sf-data-" + scope, "sf-" + scope
    mounts = {mount.get("Name") for mount in item["Mounts"]}
    if volume in mounts:
        docker("volume", "rm", volume)
    if network in item["NetworkSettings"]["Networks"]:
        docker("network", "rm", network)
    removed += 1
print("Removed private acceptance runtimes:", removed)
