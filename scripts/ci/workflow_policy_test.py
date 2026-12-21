import unittest
from workflow_policy import audit

SAFE = """name: CI
on: [push, pull_request, workflow_dispatch]
permissions:
  contents: read
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - run: npm test
"""


class WorkflowPolicyTest(unittest.TestCase):
    def test_read_only(self):
        self.assertEqual(audit(SAFE), [])

    def test_no_checkout_job(self):
        self.assertEqual(audit(SAFE.replace(
            "      - uses: actions/checkout@v4\n        with:\n          persist-credentials: false\n", "")), [])

    def test_missing_checkout_option(self):
        self.assertTrue(audit(SAFE.replace("persist-credentials: false", "fetch-depth: 0")))

    def test_credentials_true(self):
        self.assertTrue(audit(SAFE.replace("persist-credentials: false", "persist-credentials: true")))

    def test_workflow_write(self):
        self.assertTrue(audit(SAFE.replace("contents: read", "contents: write")))

    def test_workflow_missing_permissions(self):
        self.assertTrue(audit(SAFE.replace("permissions:\n  contents: read\n", "")))

    def test_job_write(self):
        self.assertTrue(audit(SAFE.replace("    runs-on:", "    permissions: write-all\n    runs-on:")))

    def test_job_checkout_without_read(self):
        self.assertTrue(audit(SAFE.replace("    runs-on:", "    permissions: {}\n    runs-on:")))

    def test_job_read(self):
        self.assertEqual(audit(SAFE.replace("    runs-on:", "    permissions:\n      contents: read\n    runs-on:")), [])

    def test_disallowed_event(self):
        self.assertTrue(audit(SAFE.replace("pull_request,", "pull_request_target,")))

    def test_privileged_workflow_run(self):
        self.assertTrue(audit(SAFE.replace("workflow_dispatch", "workflow_run")))

    def test_malformed_yaml(self):
        self.assertTrue(audit("jobs: ["))

    def test_invalid_mapping(self):
        self.assertTrue(audit("[]"))

    def test_matrix_and_mapping_events(self):
        src = SAFE.replace("on: [push, pull_request, workflow_dispatch]", "on:\n  push:\n    branches: [main]\n  pull_request:\n  workflow_dispatch:")
        src = src.replace("    runs-on:", "    strategy:\n      matrix:\n        node: [24]\n    runs-on:")
        self.assertEqual(audit(src), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
