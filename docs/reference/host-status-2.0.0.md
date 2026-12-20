# Host compatibility for 2.0.0

Vendor feeds were checked on 2026-12-19. These are separate from installed builds and previous observed compatibility. Newer vendor builds need their own native-session acceptance.

| Host or surface | Vendor feed | Observed compatibility |
| --- | --- | --- |
| CodeBuddy CN CLI | [2.191.3](https://registry.npmjs.org/@tencent-ai%2fcodebuddy-code/latest) | 2.191.3 hosted CLI |
| CodeBuddy CN IDE | [5.0.0](https://www.codebuddy.cn/docs/ide/release-notes/release-notes) | 5.0.0 installed; earlier native browser |
| WorkBuddy | [5.13.2](https://www.workbuddy.cn/v2/update?platform=workbuddy-darwin-arm64) | 5.13.2 hosted workflow and browser |

Use the [host routes](host-routes.md) and [installation guide](../03-install-and-host-verification.md) for the selected native client. Keep native package pins and compatibility variants aligned with the installed host. Mainland releases are the primary targets where distinct channels exist. International editions with equivalent maintained capabilities are untested. Retired editions are outside active 2.0 support.

The 2.0 visual candidate passed the WorkBuddy 5.13.2 built-in browser, Canvas filtering and worker attempt inspection. Native CodeBuddy installation was tested in an isolated profile. Earlier hosted WorkBuddy and CodeBuddy evidence covers native worker tasks; live MCP Apps negotiation remains host-dependent. Check the matching [installation path](../03-install-and-host-verification.md) and [release notes](../../RELEASE_NOTES.md) before upgrading your active workspace.
