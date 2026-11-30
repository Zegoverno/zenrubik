# zenrubiks

An offline 3×3 cube for the Zenbot Games tab, also available as a standalone HTML file. Scramble and play, or open Learn for a seven-stage interactive solve with optional clues and exact turns.

Drag to rotate. Select a face by tapping either view or the map; use the turn buttons or arrow keys. U/R/F/D/L/B select faces on a keyboard. S scrambles, Ctrl/Cmd+Z undoes, Shift+R resets the puzzle, C centers the nearest corner, and V resets the camera.

Install from Zenbot's marketplace or run `zen plugins add ./zenrubiks-0.1.0.tgz`. Open Games → Cube 3×3. The standalone release HTML needs WebGL, but no server.

The plugin requests no kernel permissions. It stores the current puzzle in its plugin data directory; the standalone page uses browser storage. No telemetry or external network calls.

Build with Node.js 22: `npm ci`, then `npm run pack`. MIT licensed.
