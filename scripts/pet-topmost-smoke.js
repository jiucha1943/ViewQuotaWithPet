// Native fault injection targets only off-screen windows owned by this test app.
const { BrowserWindow, screen } = require("electron"),
  { execFile } = require("node:child_process"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { PetTopmost } = require("../src/pets/topmost");
const source = String.raw`
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
public static class PetTopmostProbe {
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr w,IntPtr after,int x,int y,int cx,int cy,uint flags);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr w,int index);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w,out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr w,uint command);
  static IntPtr Pet,Peer;
  static bool NeverForeground=true;
  static bool Topmost(IntPtr w) { return (GetWindowLong(w,-20)&8)!=0; }
  static bool Above(IntPtr a,IntPtr b) {
    for(int i=0;i<10000;i++){a=GetWindow(a,3);if(a==IntPtr.Zero)return true;if(a==b)return false;}
    throw new Exception("Invalid Z-order chain");
  }
  static bool Wait(Func<bool> condition) {
    var timer=Stopwatch.StartNew();
    do {var active=GetForegroundWindow();NeverForeground&=active!=Pet && active!=Peer;
      if(condition())return true;Thread.Sleep(25);
    }while(timer.ElapsedMilliseconds<6500);return false;
  }
  static string Bool(bool value){return value?"true":"false";}
  public static string Run(long pet,long peer,int owner) {
    Pet=new IntPtr(pet);Peer=new IntPtr(peer);uint a,b;
    GetWindowThreadProcessId(Pet,out a);GetWindowThreadProcessId(Peer,out b);
    if(a!=(uint)owner || b!=(uint)owner)throw new Exception("Probe target is not owned by the smoke app");
    bool initial=Topmost(Pet);
    if(!SetWindowPos(Pet,new IntPtr(-2),0,0,0,0,0x213))throw new Exception("Demotion failed");
    bool cleared=!Topmost(Pet),restored=Wait(()=>Topmost(Pet));
    if(!SetWindowPos(Peer,new IntPtr(-1),0,0,0,0,0x213))throw new Exception("Peer placement failed");
    bool covered=!Above(Pet,Peer),raised=Wait(()=>Topmost(Pet)&&Above(Pet,Peer));
    return "{\"initialTopmost\":"+Bool(initial)+",\"nativeDemotionConfirmed\":"+Bool(cleared)+
      ",\"nativeTopmostRestored\":"+Bool(restored)+",\"peerCoveredPet\":"+Bool(covered)+
      ",\"petRaisedAbovePeer\":"+Bool(raised)+",\"testWindowsNeverForeground\":"+Bool(NeverForeground)+"}";
  }
}`;
async function run() {
  const displays = screen.getAllDisplays();
  const position = {
    x: Math.min(...displays.map((d) => d.bounds.x)) - 1000,
    y: Math.min(...displays.map((d) => d.bounds.y)) - 1000,
  };
  const options = {
    ...position,
    width: 64,
    height: 64,
    show: false,
    focusable: false,
    skipTaskbar: true,
    frame: false,
    transparent: true,
    resizable: false,
  };
  const pet = new BrowserWindow(options),
    peer = new BrowserWindow(options);
  const guard = new PetTopmost(pet);
  let focuses = 0;
  pet.on("focus", () => focuses++);
  try {
    pet.showInactive();
    peer.showInactive();
    const bounds = pet.getBounds();
    const handle = (w) =>
      w.getNativeWindowHandle().readBigUInt64LE().toString();
    const command =
      "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';Add-Type -TypeDefinition @'\n" +
      source +
      "\n'@;[PetTopmostProbe]::Run(" +
      handle(pet) +
      "," +
      handle(peer) +
      "," +
      process.pid +
      ")";
    const raw = await new Promise((resolve, reject) =>
      execFile(
        path.join(
          process.env.SystemRoot || "C:\\Windows",
          "System32/WindowsPowerShell/v1.0/powershell.exe",
        ),
        [
          "-NoLogo",
          "-NoProfile",
          "-NonInteractive",
          "-EncodedCommand",
          Buffer.from(command, "utf16le").toString("base64"),
        ],
        { windowsHide: true, timeout: 22000 },
        (error, out, err) =>
          error ? reject(new Error(err || error.message)) : resolve(out),
      ),
    );
    const native = JSON.parse(raw.trim());
    for (const [key, value] of Object.entries(native))
      assert.equal(value, true, key);
    peer.destroy();
    guard.refresh();
    assert.equal(pet.isAlwaysOnTop(), true);
    assert.equal(pet.isFocusable(), false);
    assert.deepEqual(pet.getBounds(), bounds);
    assert.equal(focuses, 0);
    pet.hide();
    guard.refresh();
    await new Promise((resolve) => setTimeout(resolve, 2100));
    assert.equal(pet.isVisible(), false);
    assert.equal(focuses, 0);
    return {
      ok: true,
      ...native,
      geometryUnchanged: true,
      hiddenWindowStayedHidden: true,
    };
  } finally {
    guard.dispose();
    if (!pet.isDestroyed()) pet.destroy();
    if (!peer.isDestroyed()) peer.destroy();
  }
}
module.exports = { run };
