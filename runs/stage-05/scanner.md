# TypeScript and LCOV — proposal only, not active

No scanner, workflow, configuration, token or coverage file was installed or changed. The measured
coverage is unknown. This is a candidate for a **separately approved** trusted CI job, not an
instruction to run a scan now. Confirm the project, subscription and analysis method first.
[Automatic and CI-based analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/automatic-analysis)
must not run together; automatic analysis cannot import test coverage. Changing mode needs approval.

Proposed `sonar-project.properties` at the repository root:

```properties
sonar.organization=sudeepreddygowni
sonar.projectKey=sudeepreddygowni_dawnproof
sonar.sources=src
sonar.tests=test
sonar.typescript.tsconfigPaths=tsconfig.json
sonar.javascript.lcov.reportPaths=coverage/lcov.info
sonar.qualitygate.wait=true
sonar.qualitygate.timeout=300
```

Use a clean, full-history checkout of the exact trusted revision and the locked dependencies.
Keep the existing build and offline tests required. For genuine LCOV, one proposed additional
secretless step is to emit source maps and run the actual compiled suite with Node 26's
[test coverage and LCOV reporter](https://nodejs.org/api/test.html#coverage-reporters):

```sh
npm run build --offline -- --sourceMap --inlineSources
mkdir -p coverage
node --enable-source-maps --experimental-test-coverage --test \
  --test-reporter=spec --test-reporter-destination=stdout \
  --test-reporter=lcov --test-reporter-destination=coverage/lcov.info dist/test/*.test.js
```

This recipe is **not validated CI evidence**. Before enabling the scan, require the tests to pass,
a fresh nonempty LCOV report with executable-line counts and `SF:` entries resolving to the
original `src/**/*.ts` at that SHA, not `dist` JavaScript or test-only files. Stop on mismatches,
missing mappings or stale reports. Never relabel paths to invent coverage, exclude failing files
or lower the quality gate. Confirm the imported measures after scanning. See Sonar's
[TypeScript configuration](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/languages/javascript-typescript-css)
and [JS/TS coverage import](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/test-coverage/javascript-typescript-test-coverage).

Only after human approval, use a reviewed commit-pinned official scanner in an isolated trusted
step, with its supported analyzer runtime, minimum permissions and a protected analysis credential
scoped to that step only. No fork-controlled code in a privileged job. Keep its task ID, not a
server URL from an artifact, and verify the completed analysis, SHA, current branch head and gate
independently. A timeout, skipped scan, missing data or neutral gate is never verification.
See the [Stage 3 safeguards and scanner links](../stage-03/sonar.md).
