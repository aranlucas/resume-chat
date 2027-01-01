# Features

| File                                                 | Covers                                                            |
| ---------------------------------------------------- | ----------------------------------------------------------------- |
| [chat.md](chat.md)                                   | Asking, follow-ups, what the model gets, starting over            |
| [failures-and-limits.md](failures-and-limits.md)     | Provider errors, empty and cut-off answers, Stop, refused input   |
| [resume-and-refresh.md](resume-and-refresh.md)       | The resume page, its cache and the refresh webhook                |
| [layout-and-theme.md](layout-and-theme.md)           | Phone and desktop layout, dark theme                              |

Before any file: Launch, Helpers and Doctor from [SKILL.md](../SKILL.md) in this shell. Files are independent and run in any order.

A step passes when it prints the expected lines and no `FAILED:`. The words in capitals in a question pick the stand-in's answer: `FAIL`, `EMPTY`, `LONG`, `CUT`, `SLOW` or `PICTURE`. Any other question gets "He knows **pangolin**" and a link.
