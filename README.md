# PlayerHighlight

A [BetterDiscord](https://betterdiscord.app) plugin that highlights players in game chat log lines relayed to Discord, such as:

```
[2026-11-02 18:33:32] Steam [Astraeos_WP] Player [Tribe]: hello
```

## Features

- Any number of player name filters, each with its own color. The first matching filter wins.
- Optional tint for the whole line; otherwise only the name is colored.
- Compact display: shorten or hide the time and map, and hide the platform and tribe. Hidden parts appear as a tooltip on the player name.
- Works on messages translated by the [AutoTranslate](https://github.com/Snusene/BetterDiscordPlugins) plugin, as long as the translation keeps the line prefix.

Changes are display only. The messages themselves are not modified.

## Installation

1. Copy `PlayerHighlight.plugin.js` to the BetterDiscord plugins folder:
   - macOS: `~/Library/Application Support/BetterDiscord/plugins/`
   - Windows: `%APPDATA%\BetterDiscord\plugins\`
   - Linux: `~/.config/BetterDiscord/plugins/`
2. Enable **PlayerHighlight** under Settings > Plugins.
3. Reload Discord (Cmd+R or Ctrl+R) so that messages already on screen are rendered again.

## Filters

Filters match the whole player name and ignore case.

| Pattern | Matches |
|---|---|
| `Player` | exactly `Player` |
| `Play*` | names starting with `Play` |
| `?layer` | any single character followed by `layer` |
| `/^pl/` | regular expression |

## Limitations

- Only lines with the platform `Steam` in the format shown above are recognized.
- Only message text is highlighted, not embeds.
- The plugin patches Discord internals, so a Discord update can break it.

## License

[MIT](LICENSE)
