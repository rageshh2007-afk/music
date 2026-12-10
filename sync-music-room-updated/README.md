# Sync Music Room — Updated

## Features
- Original host is the only authority for shared play, pause, stop, track changes and song-request approval.
- Receivers can seek their own playback position locally. Their seek never changes the host or other listeners.
- **Align with Host** returns a receiver to the room's current master playback position and play/pause state.
- A host track change loads the new track for everyone and resets local positions.
- Room chat and a separate Song Request Center.
- Original host disconnect pauses shared playback. The room remains available for the original host to reconnect using the same browser's saved host token.
- Audio URL and YouTube IFrame Player API support.

## Requirements
- Node.js LTS (18 or newer recommended)
- Internet connection for npm packages and YouTube embeds

## Run on Windows CMD
1. Open CMD in this folder (the folder containing package.json).
2. Run:
   ```cmd
   npm install
   npm start
   ```
3. Open http://localhost:3000 in Chrome.
4. Create a room, then share the room code with others.

If PowerShell says scripts are disabled, use npm.cmd install and npm.cmd start, or use Command Prompt.

## Important usage notes
- Use a direct, browser-accessible audio file URL for the Audio source. This starter does not include file uploads.
- YouTube videos must permit embedding. Browser autoplay policies may require a user click. Receivers should click Enable Audio once.
- The original host token is stored in localStorage in the host's browser. Reconnect from the same browser and enter the same room code; the saved token is sent automatically.
- For local testing, all users must access the same server URL. For friends on other networks, deploy the app to a public Node.js host and use HTTPS.

## Limitations / production hardening
This is a runnable starter, not a production-secure service. Room state and chat are in memory and are lost when the server restarts. Add persistent storage, proper user authentication, HTTPS, rate limiting, input validation, and durable room ownership before public deployment. The host token is a demo reconnect credential, not full authentication.
