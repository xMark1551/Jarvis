/* ---------- Tools Jarvis can use (they run in your browser) ---------- */
export const notes = () => JSON.parse(localStorage.getItem("jarvis-notes") || "[]");
export const tools = [
  {
    name: "get_time",
    description: "Get the current local date and time.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "open_website",
    description: "Open a website in a new browser tab.",
    input_schema: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
  },
  {
    name: "set_timer",
    description: "Set a timer that speaks when done.",
    input_schema: {
      type: "object",
      properties: { seconds: { type: "number" }, label: { type: "string" } },
      required: ["seconds"],
    },
  },
  {
    name: "save_note",
    description: "Save a note for the user.",
    input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
  {
    name: "create_folder",
    description: 'Create a folder inside the Jarvis workspace. Path is relative, like "school/math".',
    input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  },
  {
    name: "write_file",
    description: "Create a new text file in the Jarvis workspace with the given content. Never overwrites.",
    input_schema: {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
      required: ["path"],
    },
  },
  {
    name: "read_file",
    description: "Read a text file in the Jarvis workspace.",
    input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  },
  {
    name: "remember",
    description: "Save a short lesson or user preference for future sessions.",
    input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
  {
    name: "list_files",
    description: "List files and folders in the Jarvis workspace. Path is optional.",
    input_schema: { type: "object", properties: { path: { type: "string" } } },
  },
  {
    name: "open_app",
    description: "Open an installed app by its name, such as spotify, chrome or blender.",
    input_schema: {
      type: "object",
      properties: { app: { type: "string" } },
      required: ["app"],
    },
  },
  {
    name: "blender_design",
    description:
      "MANDATORY TOOL FOR ALL COMPOSITE 3D MODELING TASKS. Use this tool to create complete objects such as chairs, tables, vehicles, buildings, furniture, appliances and other objects containing multiple components. NEVER use blender_add or blender_mesh to construct individual components of a composite object. First plan ALL components, dimensions, positions, rotations and materials. Then call blender_design ONCE with the complete parts array. A chair must include its seat, backrest, armrests, support, base and wheels where appropriate. Use realistic dimensions in meters, z is up, and the floor is z=0. Use 6 to 30 parts when appropriate. Every part must have its own correct size and position. Do not create a default 2-meter cube as a substitute for a component. After building, inspect the result and correct missing components.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        parts: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              shape: {
                type: "string",
                enum: ["box", "cylinder", "cone", "sphere", "torus", "lathe", "tube", "extrude"],
                description:
                  "lathe: turned things (cup, vase, bottle, lamp shade, wheel). tube: bent rods (handle, curved leg, pipe). extrude: any flat outline with thickness (curved backrest, blade, wing, sign). Prefer these over stacking boxes.",
              },
              profile: {
                type: "array",
                items: { type: "array", items: { type: "number" } },
                description:
                  "lathe only: [radius, height] points from position. For a hollow cup go out along the bottom, up the outside, then down the inside back to radius 0.",
              },
              path: {
                type: "array",
                items: { type: "array", items: { type: "number" } },
                description: "tube only: [x,y,z] points from position; it curves through them",
              },
              radius: { type: "number", description: "tube only: thickness radius" },
              outline: {
                type: "array",
                items: { type: "array", items: { type: "number" } },
                description: "extrude only: [x,y] corner points in order, not crossing. Rotate x by 90 to stand it up.",
              },
              thickness: { type: "number", description: "extrude only" },
              taper: { type: "number", description: "box, cylinder, extrude: top width divided by bottom width" },
              soft: { type: "boolean", description: "box or extrude: puffy cushion look" },
              size: {
                type: "array",
                items: { type: "number" },
                description: "needed for box, cylinder, cone, sphere, torus",
              },
              position: { type: "array", items: { type: "number" } },
              rotation: { type: "array", items: { type: "number" }, description: "degrees [x, y, z]" },
              color: { type: "string", description: "#rrggbb or a basic color name" },
              metallic: { type: "number" },
              roughness: { type: "number" },
              bevel: { type: "number", description: "edge rounding in meters" },
              material: {
                type: "string",
                enum: ["wood", "leather", "rubber", "fabric", "concrete", "metal", "car_paint", "plastic", "glass"],
                description: "realistic surface; sets metallic and roughness itself, color tints it",
              },
              cuts: {
                type: "array",
                description: "holes and openings (windows, wheel arches, bores) subtracted from this part",
                items: {
                  type: "object",
                  properties: {
                    shape: { type: "string", enum: ["box", "cylinder"] },
                    size: { type: "array", items: { type: "number" } },
                    position: { type: "array", items: { type: "number" }, description: "relative to the part" },
                    rotation: { type: "array", items: { type: "number" } },
                  },
                  required: ["shape", "size", "position"],
                },
              },
              array: {
                type: "object",
                description: "repeat the part (fins, slats, stairs, bolts in a row)",
                properties: { count: { type: "integer" }, offset: { type: "array", items: { type: "number" } } },
              },
              solidify: { type: "number", description: "wall thickness in meters for open surfaces" },
              subdivide: { type: "integer", description: "0 to 3, smooths and rounds the shape" },
              mirror_x: { type: "boolean" },
              mirror_y: { type: "boolean" },
            },
            required: ["name", "shape", "position"],
          },
        },
      },
      required: ["name", "parts"],
    },
  },
  {
    name: "blender_add",
    description:
      "ONLY for creating ONE simple standalone primitive when the user explicitly requests a basic shape, such as a cube, sphere or cylinder. NEVER use this tool for individual components of furniture, vehicles, buildings or other composite objects. For those tasks, always use blender_design.",
    input_schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["cube", "sphere", "cylinder", "cone", "plane", "torus", "monkey"] },
        name: { type: "string" },
        x: { type: "number" },
        y: { type: "number" },
        z: { type: "number" },
        size: { type: "number" },
        color: {
          type: "string",
          description: "red, green, blue, yellow, orange, purple, pink, white, black, gray, brown or cyan",
        },
      },
      required: ["type"],
    },
  },
  {
    name: "blender_mesh",
    description:
      "Build any custom shape from vertices [x,y,z] relative to its position (z is up) and faces (lists of vertex numbers starting at 0, counter-clockwise seen from outside). Use when blender_add has no suitable shape.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        vertices: { type: "array", items: { type: "array", items: { type: "number" } } },
        faces: { type: "array", items: { type: "array", items: { type: "integer" } } },
        x: { type: "number" },
        y: { type: "number" },
        z: { type: "number" },
        color: { type: "string" },
      },
      required: ["vertices", "faces"],
    },
  },
  {
    name: "blender_run_code",
    description:
      "Run Python (bpy) code in Blender for things the other blender tools can't do: bevel, smooth shading, modifiers, materials, lights, camera. The user must approve every run and sees the code. Keep it short, print what you did, and read the matching skills/blender-*.md file first.",
    input_schema: {
      type: "object",
      properties: {
        code: { type: "string", description: "Python code. bpy is already imported." },
        purpose: { type: "string", description: "One plain sentence for the user: what this code does." },
      },
      required: ["code", "purpose"],
    },
  },
  {
    name: "blender_modify",
    description:
      "Change an existing Blender object. Omit name to use the selected object. x,y,z set its position; scale is a uniform multiplier; rotate_x/y/z are degrees.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        x: { type: "number" },
        y: { type: "number" },
        z: { type: "number" },
        scale: { type: "number" },
        rotate_x: { type: "number" },
        rotate_y: { type: "number" },
        rotate_z: { type: "number" },
        color: { type: "string" },
      },
    },
  },
  {
    name: "blender_delete",
    description: "Delete one Blender object by name.",
    input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
  {
    name: "blender_list",
    description: "List the objects in the Blender scene.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "blender_clear",
    description: "Delete every mesh object in the Blender scene (keeps camera and lights).",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "blender_render",
    description: "Render the Blender scene to an image file in the home folder.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "blender_inspect",
    description:
      "See the model: returns one picture with three-quarter, front and side views. Call after building or changing an object, compare it with the request, then fix what is wrong.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "blender_finish",
    description:
      "Once the model is right: add floor, lights, camera and background, and save .blend and .glb copies to jarvis_projects.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string" }, style: { type: "string", enum: ["studio", "outdoor", "dramatic"] } },
    },
  },
  {
    name: "blender_visual_mode",
    description:
      "Turn visible mode on (a cursor shows what Jarvis is doing and changes are animated) or off (instant changes).",
    input_schema: { type: "object", properties: { visible: { type: "boolean" } }, required: ["visible"] },
  },
  {
    name: "screenshot",
    description: "Take a screenshot of the main screen so you can see it. Needs mouse control turned on by the user.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "list_windows",
    description: "List the names of open windows. Needs mouse control turned on.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "focus_window",
    description: "Bring a window to the front (restores it if minimized). Give part of its title, e.g. 'spotify'.",
    input_schema: { type: "object", properties: { window: { type: "string" } }, required: ["window"] },
  },
  {
    name: "list_buttons",
    description:
      "List the buttons, menus, tabs, links and text fields of a window by name. Leave window empty for the front window.",
    input_schema: { type: "object", properties: { window: { type: "string" } } },
  },
  {
    name: "click_button",
    description: "Click a button, menu, tab, link or text field by its name. More reliable than mouse_click.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string" }, window: { type: "string" }, double: { type: "boolean" } },
      required: ["name"],
    },
  },
  {
    name: "mouse_click",
    description: "Move the real mouse to x,y (pixels in the latest screenshot) and click.",
    input_schema: {
      type: "object",
      properties: {
        x: { type: "number" },
        y: { type: "number" },
        button: { type: "string", enum: ["left", "right"] },
        double: { type: "boolean" },
      },
      required: ["x", "y"],
    },
  },
  {
    name: "mouse_move",
    description: "Move the real mouse to x,y (pixels in the latest screenshot) without clicking.",
    input_schema: {
      type: "object",
      properties: { x: { type: "number" }, y: { type: "number" } },
      required: ["x", "y"],
    },
  },
  {
    name: "scroll",
    description: "Scroll the mouse wheel. Positive scrolls down, negative scrolls up. About 3 is a small scroll.",
    input_schema: { type: "object", properties: { amount: { type: "number" } }, required: ["amount"] },
  },
  {
    name: "type_text",
    description: "Type text on the keyboard into whatever has focus (max 300 characters).",
    input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
  {
    name: "press_key",
    description: "Press one key or shortcut.",
    input_schema: {
      type: "object",
      properties: {
        key: {
          type: "string",
          enum: [
            "enter",
            "tab",
            "escape",
            "backspace",
            "delete",
            "up",
            "down",
            "left",
            "right",
            "home",
            "end",
            "pageup",
            "pagedown",
            "space",
            "f5",
            "ctrl+a",
            "ctrl+c",
            "ctrl+v",
            "ctrl+x",
            "ctrl+z",
            "ctrl+y",
            "ctrl+f",
            "ctrl+s",
            "ctrl+l",
            "ctrl+t",
          ],
        },
      },
      required: ["key"],
    },
  },
  {
    name: "list_notes",
    description: "List the notes the user saved.",
    input_schema: { type: "object", properties: {} },
  },
];
