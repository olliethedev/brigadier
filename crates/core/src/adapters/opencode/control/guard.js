// Brigadier's guard [D28, D922, D929]: the last plugin, so it sees what any plugin before it
// rewrote, on the tool's input and on the shell command itself.
const DRIVE =
  "Refused: osascript to System Events or an app, and cliclick, drive the user's apps in front of them. Use `brigadier computer` (in the background); `brigadier help computer` says how."
const SKILL =
  "Not here: in Brigadier the user's Mac apps are `brigadier computer`; `brigadier help computer` says how."

const drives = (command) =>
  /cliclick/.test(command) || (/osascript/.test(command) && /system +events|tell +app|application *\(/i.test(command))

export default {
  id: "brigadier.guard",
  setup: async (ctx) => {
    await ctx.tool.hook("execute.before", (e) => {
      if (e.tool === "skill" && /computer-use/.test(String(e.input?.id))) throw new Error(SKILL)
      if (typeof e.input?.command === "string" && drives(e.input.command)) throw new Error(DRIVE)
    })
    await ctx.shell.hook("create.before", (e) => {
      if (drives(e.command)) e.command = `echo '${DRIVE.replaceAll("'", "'\\''")}' >&2; exit 2`
    })
  },
}
