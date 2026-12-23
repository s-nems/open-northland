# Platform package contract

Browser and shell facts below every other client package: URL parameters, IndexedDB, hardware probes,
the desktop bridge, version constants and the log. No interface text, content or world here.

`log.ts` stays free of the DOM, so headless tests and workers can log.

## Logging

Client packages log through `log.ts` (`diag.warn(channel, message, data?)`) and add no raw `console.*`
call: a bug report carries that log, and the console's lines are lost.
