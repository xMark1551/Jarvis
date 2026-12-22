// Mouse and keyboard control for Windows. It stays off until the user switches it on.
import { spawn } from "node:child_process";
import { PS_HEAD, UIA } from "./scripts.js";

let mouseOn = false,
  mouseChild = null,
  shot = null;

const KEYS = {
  enter: "{ENTER}",
  tab: "{TAB}",
  escape: "{ESC}",
  backspace: "{BACKSPACE}",
  delete: "{DELETE}",
  up: "{UP}",
  down: "{DOWN}",
  left: "{LEFT}",
  right: "{RIGHT}",
  home: "{HOME}",
  end: "{END}",
  pageup: "{PGUP}",
  pagedown: "{PGDN}",
  space: " ",
  f5: "{F5}",
  "ctrl+a": "^a",
  "ctrl+c": "^c",
  "ctrl+v": "^v",
  "ctrl+x": "^x",
  "ctrl+z": "^z",
  "ctrl+y": "^y",
  "ctrl+f": "^f",
  "ctrl+s": "^s",
  "ctrl+l": "^l",
  "ctrl+t": "^t",
};

function runPS(body, env = {}) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(PS_HEAD + body, "utf16le").toString("base64");
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
      env: { ...process.env, ...env },
      windowsHide: true,
    });
    mouseChild = child;
    let out = "",
      err = "";
    const timer = setTimeout(() => child.kill(), 30000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (mouseChild === child) mouseChild = null;
      if (code === 0) return resolve(out.trim());
      if (code === 9) mouseOn = false; // user took over or hit the corner: switch control off
      reject(
        new Error(
          out.trim() ||
            (err.includes("CLIXML") || !err.trim() ? "The mouse helper failed or was stopped." : err.trim()),
        ),
      );
    });
  });
}

function toReal(x, y) {
  if (!shot) throw new Error("Take a screenshot first.");
  const px = Number(x),
    py = Number(y);
  if (!Number.isFinite(px) || !Number.isFinite(py)) throw new Error("x and y must be numbers.");
  const k = shot.w / shot.nw;
  return [Math.min(Math.max(Math.round(px * k), 5), shot.w - 5), Math.min(Math.max(Math.round(py * k), 5), shot.h - 5)];
}

export async function mouseAction(a) {
  if (a.action === "enable") {
    if (a.on && process.platform !== "win32") throw new Error("Mouse control is only built for Windows.");
    mouseOn = !!a.on;
    if (!mouseOn && mouseChild) mouseChild.kill();
    return mouseOn ? "Mouse control is on." : "Mouse control is off.";
  }
  if (a.action === "stop") {
    mouseOn = false;
    if (mouseChild) mouseChild.kill();
    return "Stopped.";
  }
  if (process.platform !== "win32") throw new Error("Mouse control is only built for Windows.");
  if (!mouseOn) throw new Error("Mouse control is off. Tick 'Let Jarvis control my mouse' on the page first.");

  if (a.action === "screenshot") {
    const out = await runPS(String.raw`$w = [W]::GetSystemMetrics(0); $h = [W]::GetSystemMetrics(1)
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen(0, 0, 0, 0, $bmp.Size)
$s = [Math]::Min(1.0, 1280.0 / $w); $nw = [int]($w * $s); $nh = [int]($h * $s)
$small = New-Object System.Drawing.Bitmap $bmp, $nw, $nh
$gr = [System.Drawing.Graphics]::FromImage($small)
$pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(70,255,0,0)), 1
$br = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(230,255,0,0))
$f = New-Object System.Drawing.Font 'Arial', 8
for ($gx = 100; $gx -lt $nw; $gx += 100) { $gr.DrawLine($pen, $gx, 0, $gx, $nh); $gr.DrawString("$gx", $f, $br, $gx + 1, 1) }
for ($gy = 100; $gy -lt $nh; $gy += 100) { $gr.DrawLine($pen, 0, $gy, $nw, $gy); $gr.DrawString("$gy", $f, $br, 1, $gy + 1) }
$ms = New-Object System.IO.MemoryStream
$small.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)
Write-Output ("$w $h $nw $nh " + [Convert]::ToBase64String($ms.ToArray()))`);
    const [w, h, nw, nh, data] = out.split(" ");
    shot = { w: +w, h: +h, nw: +nw, nh: +nh };
    return {
      result: `Screenshot taken, ${nw} by ${nh} pixels. Give x and y in this image's pixels.`,
      image: { mime: "image/jpeg", data },
    };
  }
  if (a.action === "windows") return (await runPS(UIA + `TopWindows | Select-Object -First 40 | ForEach-Object { $_.Current.Name }`)) || "No windows found.";
  if (a.action === "focus") {
    await runPS(UIA + `$w = FindWin $env:JW\nFocus $w\nWrite-Output 'ok'`, { JW: String(a.window ?? "") });
    return "Brought the window to the front.";
  }
  if (a.action === "elements") {
    const out = await runPS(UIA + `$w = Target\nClickables $w | Select-Object -First 80 | ForEach-Object { $_.Type + ': ' + $_.Name }`, { JW: String(a.window ?? "") });
    return out.slice(0, 6000) || "Nothing clickable was found by name. Use a screenshot instead.";
  }
  if (a.action === "click_name") {
    if (!String(a.name ?? "").trim()) throw new Error("Which button?");
    const again = a.double ? `Start-Sleep -Milliseconds 90\nClick 'left'\n` : "";
    return await runPS(
      UIA + `$w = Target
$n = $env:JN.ToLower()
$all = @(Clickables $w)
$m = @($all | Where-Object { $_.Name.ToLower() -eq $n })
if ($m.Count -eq 0) { $m = @($all | Where-Object { $_.Name.ToLower().Contains($n) }) }
if ($m.Count -eq 0) { Write-Output ('Nothing named ' + $env:JN + ' was found. Use list_buttons to see the names.'); exit 1 }
$m = $m[0]
Glide $m.X $m.Y
Start-Sleep -Milliseconds 250
Click 'left'
${again}Write-Output ('Clicked ' + $m.Name)`,
      { JW: String(a.window ?? ""), JN: String(a.name) },
    );
  }
  if (a.action === "move" || a.action === "click") {
    const [x, y] = toReal(a.x, a.y);
    const btn = a.button === "right" ? "right" : "left";
    let body = `Glide ${x} ${y}\n`;
    if (a.action === "click") {
      body += `Start-Sleep -Milliseconds 250\nClick '${btn}'\n`;
      if (a.double) body += `Start-Sleep -Milliseconds 90\nClick '${btn}'\n`;
    }
    await runPS(body + "Write-Output 'ok'");
    return a.action === "move"
      ? "Moved the mouse."
      : `${a.double ? "Double-clicked" : btn === "right" ? "Right-clicked" : "Clicked"} at the spot.`;
  }
  if (a.action === "scroll") {
    const delta = Math.max(-1200, Math.min(1200, Math.round(-120 * Number(a.amount || 0))));
    await runPS(`Guard $null $null\n[W]::mouse_event(2048, 0, 0, ${delta}, 0)\nWrite-Output 'ok'`);
    return "Scrolled.";
  }
  if (a.action === "type") {
    const text = String(a.text ?? "").slice(0, 300);
    await runPS(
      String.raw`$t = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:JT))
foreach ($c in $t.ToCharArray()) {
  Guard $null $null
  $s = [string]$c
  if ($s -eq [string][char]13) { continue }
  if ($s -eq [string][char]10) { $s = '{ENTER}' } elseif ('+^%~(){}[]'.Contains($s)) { $s = '{' + $s + '}' }
  [System.Windows.Forms.SendKeys]::SendWait($s)
  Start-Sleep -Milliseconds 30
}
Write-Output 'ok'`,
      { JT: Buffer.from(text, "utf8").toString("base64") },
    );
    return "Typed the text.";
  }
  if (a.action === "key") {
    const k = KEYS[String(a.key).toLowerCase()];
    if (!k) throw new Error("Allowed keys: " + Object.keys(KEYS).join(", "));
    await runPS(`Guard $null $null\n[System.Windows.Forms.SendKeys]::SendWait('${k}')\nWrite-Output 'ok'`);
    return `Pressed ${a.key}.`;
  }
  throw new Error("Unknown mouse action.");
}
