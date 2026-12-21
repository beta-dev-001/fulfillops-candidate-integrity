"""FulfillOps read-only CI workflow contract. Not a general security scanner."""
from pathlib import Path
import sys
import yaml

ALLOWED_EVENTS = {"push", "pull_request", "workflow_dispatch"}
READ_ONLY = {"contents": "read"}


def audit(source):
    """Return human-readable violations for one direct workflow."""
    try:
        # BaseLoader preserves the GitHub Actions key 'on' as a string and
        # parses the literal false checkout input as the string 'false'.
        workflow = yaml.load(source, Loader=yaml.BaseLoader)
    except yaml.YAMLError:
        return ["invalid workflow YAML"]
    if not isinstance(workflow, dict):
        return ["workflow must be a mapping"]
    errors = []
    events = workflow.get("on")
    if isinstance(events, str):
        events = [events]
    elif isinstance(events, dict):
        events = list(events)
    if not isinstance(events, list) or not events or any(
        not isinstance(event, str) or event not in ALLOWED_EVENTS for event in events
    ):
        errors.append("only push, pull_request and workflow_dispatch are allowed")
    if workflow.get("permissions") != READ_ONLY:
        errors.append("workflow permissions must be exactly contents: read")
    jobs = workflow.get("jobs")
    if not isinstance(jobs, dict) or not jobs:
        return errors + ["workflow must declare jobs"]
    for job_id, job in jobs.items():
        if not isinstance(job, dict):
            errors.append(f"{job_id}: invalid job")
            continue
        effective = job.get("permissions", workflow.get("permissions"))
        if effective not in (READ_ONLY, {}):
            errors.append(f"{job_id}: job must not override with broader permissions")
        steps = job.get("steps")
        if not isinstance(steps, list) or not steps:
            errors.append(f"{job_id}: direct jobs with steps required")
            continue
        for i, step in enumerate(steps, 1):
            if not isinstance(step, dict):
                errors.append(f"{job_id}: step {i} must be a mapping")
                continue
            uses = step.get("uses", "")
            if not isinstance(uses, str):
                errors.append(f"{job_id}: invalid action reference")
                continue
            if uses.lower().startswith("actions/checkout@"):
                settings = step.get("with")
                if effective != READ_ONLY:
                    errors.append(f"{job_id}: checkout requires contents: read")
                if not isinstance(settings, dict) or settings.get("persist-credentials") != "false":
                    errors.append(f"{job_id}: checkout must set persist-credentials: false")
    return errors


def main():
    root = Path(sys.argv[1]) if len(sys.argv) == 2 else Path(".github/workflows")
    files = sorted([*root.glob("*.yml"), *root.glob("*.yaml")])
    if not files:
        print("No workflows found")
        return 1
    failed = False
    for path in files:
        errors = audit(path.read_text(encoding="utf-8"))
        if errors:
            failed = True
            for error in errors:
                print(f"{path.name}: FAIL: {error}")
        else:
            print(f"{path.name}: PASS")
    print("Workflow security policy: " + ("FAIL" if failed else "PASS"))
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
