# Jarvis

A voice assistant that runs on your computer. It can open apps, control the mouse, work with files and build things in Blender.

## Run it

```
npm start        # runs the server, then open http://localhost:3000
npm run app      # runs the server and opens Jarvis in its own window
```

On Windows you can also double-click `start-jarvis.vbs` to start it with no console window.
Choose your AI model and add its API key on the page. Keys are saved in `jarvis-settings.json`, which Git ignores.

## Folder map

```
server.js                  Starts the server
launch.js                  Starts the server and opens the app window
start-jarvis.vbs           Windows shortcut to launch.js, with no console

src/
  config.js                Port, workspace folder, safe path check
  routes.js                Security checks, API routes, file serving
  http.js                  Helpers to send and read HTTP data
  prompt.js                What Jarvis is told on each request (plus memory and skills)
  providers.js             Gemini, Ollama and other AI models, settings and keys
  actions/
    local.js               Files, saved lessons, opening apps
    apps.js                Opens apps (short list, then the Start menu)
    blender.js             Starts Blender and sends it commands
    mouse/index.js         Mouse, keyboard, screenshots, click-by-name
    mouse/scripts.js       The PowerShell code that mouse/index.js runs

public/
  index.html               The page layout
  css/style.css            Look and feel
  js/
    main.js                Starts everything and wires the buttons
    dom.js                 Shared page elements and the orb state
    tools.js               The list of tools the AI is told about
    runners.js             What each tool does when the AI calls it
    api.js                 Calls from the page to the server
    brain.js               Sends messages to the AI and runs its tools
    settings.js            Model picker and API keys
    voice.js               Microphone and speaking

blender/
  blender_jarvis_bridge.py Runs inside Blender and does the building

starter-skills/            Short how-to notes Jarvis reads (copied into jarvis-workspace/skills)

jarvis-workspace/          The only folder Jarvis can write to
  memory.md                Lessons Jarvis saved (not committed)
  skills/                  How-to notes Jarvis saved (not committed)
```

## Blender code mode

`blender_run_code` lets Jarvis run Python inside Blender for things the fixed tools can't do (bevel, materials, lights, camera).
Every run shows you the code first and waits for you to press Run it. Code containing file, network or program access gets a warning.
It only works in a Blender that Jarvis started itself ("open Blender"), because Jarvis gives that Blender a secret code. Blender windows you open yourself stay on the safe fixed commands only.

## Adding a new tool

1. Describe it in `public/js/tools.js` so the AI knows it exists.
2. Say what it does in `public/js/runners.js`.
3. Add the matching action in `src/actions/` and, if it needs a new route, in `src/routes.js`.
