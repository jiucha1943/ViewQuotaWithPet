using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

// A child of Explorer's taskbar, never a floating/topmost desktop window.
// Layered rendering adapted from RHPLUSSEUNG/codex-usage-monitor and
// upstream-ray/codex-usage-monitor. See THIRD_PARTY_NOTICES.md.
public sealed class QuotaTaskbar : Form {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr hwnd);
  [DllImport("user32.dll")] static extern IntPtr SetParent(IntPtr hwnd, IntPtr parent);
  [DllImport("user32.dll", EntryPoint = "SetWindowLongW")] static extern int SetWindowLong(IntPtr hwnd, int index, int value);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWindowLong(IntPtr hwnd, int index);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out Rect rect);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr hwnd);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr hwnd, IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr value);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr value);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("user32.dll", SetLastError = true)] static extern bool UpdateLayeredWindow(
    IntPtr hwnd, IntPtr destinationDc, IntPtr destination, ref NativeSize size,
    IntPtr sourceDc, ref NativePoint source, uint colorKey, ref BlendFunction blend, uint flags);
  [StructLayout(LayoutKind.Sequential)] struct NativeSize { public int Width, Height; }
  [StructLayout(LayoutKind.Sequential)] struct NativePoint { public int X, Y; }
  [StructLayout(LayoutKind.Sequential, Pack = 1)] struct BlendFunction { public byte Operation, Flags, Alpha, Format; }
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
  public class Row { public string label; public string providerId; public string period; public string windowLabel; public string iconKind; public string iconText; public string iconColor; public string darkIcon; public string lightIcon; public double? remainingPercent; public double? timePercent; public string countdown; public bool stale; public bool parseError; public bool loading; }
  public class Labels { public string hint = "ViewQuotaWithPet limits"; public string remaining = "{0}% remaining"; public string unavailable = "Unavailable"; public string stale = " (previous reading)"; public string loading = "Querying…"; }
  public class State { public bool visible = true; public int offset; public string icon; public Row[] rows = new Row[0]; public Labels strings = new Labels(); }
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
  readonly IntPtr taskbar;
  State state = new State();
  Image picture;
  readonly Dictionary<string, Image> icons = new Dictionary<string, Image>();
  readonly ToolTip tooltip = new ToolTip();
  readonly System.Windows.Forms.Timer animationTimer = new System.Windows.Forms.Timer();
  public bool AnimationRunning { get { return animationTimer.Enabled; } }
  public int AnimationFrames { get; private set; }
  string reportedState;
  bool needsRender = true;
  public bool Rendered { get; private set; }
  public int RenderError { get; private set; }
  int renderedWidth, renderedHeight;
  bool hover, lightTheme = ReadLightTheme();
  // Logical pixels, independent of taskbar height. Text uses pixel fonts.
  public float RenderScale { get; set; }
  uint observedDpi;
  float Scale(int height) { return Math.Min(RenderScale, height / 40f); }
  public QuotaTaskbar(IntPtr parent) {
    taskbar = parent;
    try { observedDpi = GetDpiForWindow(parent); RenderScale = observedDpi / 96f; } catch { RenderScale = 1f; }
    if (RenderScale <= 0) RenderScale = 1f;
    Text = "ViewQuotaWithPet taskbar usage";
    AccessibleName = state.strings.hint;
    FormBorderStyle = FormBorderStyle.None;
    TopLevel = false;
    ShowInTaskbar = false;
    AutoScaleMode = AutoScaleMode.None;
    Cursor = Cursors.Hand;
    animationTimer.Interval = 33;
    animationTimer.Tick += delegate {
      if (!state.visible || !IsHandleCreated || !IsWindow(taskbar) || GetParent(Handle) != taskbar) { animationTimer.Stop(); return; }
      // Publish a new surface only; layout, theme and taskbar discovery stay on the 500ms loop.
      Rendered = Present(renderedWidth, renderedHeight);
      needsRender = !Rendered;
      AnimationFrames++;
    };
    MouseEnter += delegate { hover = true; needsRender = true; Position(); };
    MouseLeave += delegate { hover = false; needsRender = true; Position(); };
    MouseUp += delegate(object sender, MouseEventArgs e) { if (e.Button == MouseButtons.Left) Emit("click"); else if (e.Button == MouseButtons.Right) Emit("contextmenu"); };
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      CreateParams cp = base.CreateParams;
      cp.Parent = taskbar;
      cp.Style = 0x40000000 | 0x04000000; // WS_CHILD | WS_CLIPSIBLINGS
      cp.ExStyle = 0x08000000 | 0x00000080 | 0x00080000; // NOACTIVATE | TOOLWINDOW | LAYERED
      return cp;
    }
  }
  protected override void WndProc(ref Message message) {
    // Right-click belongs to ViewQuotaWithPet; do not forward a taskbar context menu to Explorer.
    if (message.Msg == 0x007B) { message.Result = IntPtr.Zero; return; } // WM_CONTEXTMENU
    base.WndProc(ref message);
  }
  void Emit(string type) {
    Rect r; GetWindowRect(Handle, out r);
    Console.WriteLine(Json.Serialize(new { type = type, attached = GetParent(Handle) == taskbar,
      visible = IsWindowVisible(Handle), child = (GetWindowLong(Handle, -16) & 0x40000000) != 0,
      rendered = Rendered, renderError = RenderError,
      hwnd = Handle.ToInt64(), parent = taskbar.ToInt64(), x = r.Left, y = r.Top,
      width = r.Right - r.Left, height = r.Bottom - r.Top }));
    Console.Out.Flush();
  }
  public void UpdateState(State next) {
    state = next;
    HashSet<string> needed = new HashSet<string>();
    foreach (Row row in next.rows) foreach (string data in new string[] {row.darkIcon,row.lightIcon}) if (!String.IsNullOrEmpty(data)) needed.Add(data);
    foreach (string data in new List<string>(icons.Keys)) if (!needed.Contains(data)) { icons[data].Dispose(); icons.Remove(data); }
    foreach (string data in needed) if (!icons.ContainsKey(data)) { try { using (MemoryStream stream=new MemoryStream(Convert.FromBase64String(data))) using (Image image=Image.FromStream(stream)) icons[data]=new Bitmap(image); } catch {} }
    if (!String.IsNullOrEmpty(next.icon)) {
      try {
        using (MemoryStream stream = new MemoryStream(Convert.FromBase64String(next.icon))) {
          using (Image source = Image.FromStream(stream)) { if (picture != null) picture.Dispose(); picture = new Bitmap(source); }
        }
      } catch { }
    }
    string hint = state.strings.hint;
    foreach (Row row in state.rows) hint += "\n" + row.label + ": " + (row.loading ? state.strings.loading : row.parseError ? "error" : Ready(row) ? String.Format(state.strings.remaining, Math.Round(row.remainingPercent.Value)) + " · " + row.countdown : state.strings.unavailable);
    tooltip.SetToolTip(this, hint);
    AccessibleName = hint;
    needsRender = true;
    Position();
  }
  List<List<Row>> Groups() {
    List<List<Row>> groups=new List<List<Row>>();
    foreach (Row row in state.rows) { if (groups.Count==0 || groups[groups.Count-1][0].providerId!=row.providerId) groups.Add(new List<Row>()); groups[groups.Count-1].Add(row); }
    return groups;
  }
  float LogicalWidth(bool compact) { float width=0; foreach (List<Row> group in Groups()) width+=(compact?28:36)+group.Count*(compact?66:80); return Math.Max(120,width); }
  public void Position() {
    if (!IsWindow(taskbar) || !IsHandleCreated || GetParent(Handle) != taskbar) { animationTimer.Stop(); Hide(); return; }
    Rect tr, client; GetWindowRect(taskbar, out tr); GetClientRect(taskbar, out client);
    int height = client.Bottom, available = client.Right;
    try { uint dpi = GetDpiForWindow(taskbar); if (dpi > 0 && dpi != observedDpi) { observedDpi = dpi; RenderScale = dpi / 96f; needsRender = true; } } catch { }
    // Horizontal taskbars only: no detached fallback on unsupported layouts.
    if (height > available || height < 1) { animationTimer.Stop(); Hide(); return; }
    IntPtr notify = FindWindowEx(taskbar, IntPtr.Zero, "TrayNotifyWnd", null);
    Rect nr;
    if (notify != IntPtr.Zero && GetWindowRect(notify, out nr)) available = Math.Max(0, nr.Left - tr.Left);
    float scale = Scale(height);
    int agents = Math.Max(1, Groups().Count);
    int preferred = (int)Math.Ceiling(LogicalWidth(false) * scale);
    int compact = (int)Math.Ceiling(LogicalWidth(true) * scale);
    int width = available >= preferred ? preferred : available >= compact ? compact : Math.Min(available, (int)Math.Ceiling(agents * 32 * scale));
    bool light = ReadLightTheme();
    if (light != lightTheme) { lightTheme = light; needsRender = true; }
    int offset = Math.Max(0, Math.Min(state.offset, Math.Max(0, available - width)));
    bool show = state.visible && width > 0;
    // Keep the native child above taskbar siblings, without activating any app.
    SetWindowPos(Handle, IntPtr.Zero, available - width - offset, 0, width, height,
      0x0010u | (show ? 0x0040u : 0x0080u)); // NOACTIVATE + SHOWWINDOW/HIDEWINDOW
    if (show && (needsRender || width != renderedWidth || height != renderedHeight)) {
      Rendered = Present(width, height);
      needsRender = !Rendered;
      renderedWidth = width; renderedHeight = height;
    }
    bool loading = false;
    foreach (Row row in state.rows) if (row.loading) { loading = true; break; }
    if (show && loading && Rendered && width >= compact) animationTimer.Start(); else animationTimer.Stop();
    string currentState = show + ":" + available + ":" + width + ":" + height + ":" + Rendered + ":" + RenderError;
    if (reportedState != currentState) { reportedState = currentState; Emit("attached"); }
  }
  // WM_PAINT alone does not publish a surface to Explorer's composed taskbar.
  // Supply a premultiplied-alpha bitmap through UpdateLayeredWindow instead.
  bool Present(int width, int height) {
    using (Bitmap bitmap = RenderSurface(width, height)) {
      IntPtr screenDc = GetDC(IntPtr.Zero);
      IntPtr memoryDc = CreateCompatibleDC(screenDc);
      IntPtr nativeBitmap = bitmap.GetHbitmap(Color.FromArgb(0));
      IntPtr previous = SelectObject(memoryDc, nativeBitmap);
      try {
        NativeSize size = new NativeSize { Width = width, Height = height };
        NativePoint source = new NativePoint();
        BlendFunction blend = new BlendFunction { Alpha = 255, Format = 1 };
        bool ok = UpdateLayeredWindow(Handle, screenDc, IntPtr.Zero, ref size, memoryDc, ref source, 0, ref blend, 2);
        RenderError = ok ? 0 : Marshal.GetLastWin32Error();
        return ok;
      } finally {
        SelectObject(memoryDc, previous); DeleteObject(nativeBitmap);
        DeleteDC(memoryDc); ReleaseDC(IntPtr.Zero, screenDc);
      }
    }
  }
  // The taskbar follows SystemUsesLightTheme (not the app theme).
  public static bool ReadLightTheme() {
    try {
      using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")) {
        object value = key == null ? null : key.GetValue("SystemUsesLightTheme");
        return value is int && (int)value != 0;
      }
    } catch { return false; }
  }
  public bool LightTheme { get { return lightTheme; } set { lightTheme = value; needsRender = true; } }
  public Bitmap RenderSurface(int width, int height) {
    Bitmap bitmap = new Bitmap(width, height, PixelFormat.Format32bppPArgb);
    bitmap.SetResolution(96, 96);
    using (Graphics graphics = Graphics.FromImage(bitmap)) {
      // Alpha 1 keeps the whole widget clickable while letting the taskbar's
      // own material show through, like the native tray buttons.
      graphics.Clear(Color.FromArgb(1, 0, 0, 0));
      graphics.SmoothingMode = SmoothingMode.AntiAlias;
      graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
      graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
      // ClearType needs an opaque backdrop; grayscale AA composes correctly.
      graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
      DrawContent(graphics, width, height);
    }
    return bitmap;
  }
  static GraphicsPath RoundedRect(RectangleF r, float radius) {
    GraphicsPath path = new GraphicsPath();
    float d = radius * 2;
    path.AddArc(r.X, r.Y, d, d, 180, 90);
    path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
    path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
    path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
    path.CloseFigure();
    return path;
  }
  static bool Ready(Row row) {
    return !row.loading && !row.parseError && row.remainingPercent.HasValue && row.timePercent.HasValue && !String.IsNullOrEmpty(row.countdown);
  }
  // Start at the midpoint of the upper-right rounded corner, clockwise. Each
  // corner-to-corner quarter has equal length; flatten before clipping by length.
  public static GraphicsPath QuotaPath(RectangleF r, float radius) {
    GraphicsPath path = new GraphicsPath(); float d = radius * 2;
    path.AddArc(r.Right - d, r.Y, d, d, 315, 45);
    path.AddLine(r.Right, r.Y + radius, r.Right, r.Bottom - radius);
    path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
    path.AddLine(r.Right - radius, r.Bottom, r.X + radius, r.Bottom);
    path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
    path.AddLine(r.X, r.Bottom - radius, r.X, r.Y + radius);
    path.AddArc(r.X, r.Y, d, d, 180, 90);
    path.AddLine(r.X + radius, r.Y, r.Right - radius, r.Y);
    path.AddArc(r.Right - d, r.Y, d, d, 270, 45);
    path.CloseFigure(); return path;
  }
  public static PointF[] ProgressPoints(GraphicsPath path, double percent) {
    using (GraphicsPath flat = (GraphicsPath)path.Clone()) {
      flat.Flatten(null, .05f); PointF[] points = flat.PathPoints;
      double length = 0;
      for (int i = 1; i < points.Length; i++) length += Distance(points[i-1], points[i]);
      double left = length * Math.Max(0, Math.Min(100, percent)) / 100;
      List<PointF> result = new List<PointF>(); result.Add(points[0]);
      for (int i = 1; i < points.Length && left > 0; i++) {
        double segment = Distance(points[i-1], points[i]);
        if (segment <= left) { result.Add(points[i]); left -= segment; }
        else { float f = (float)(left / segment); result.Add(new PointF(points[i-1].X + (points[i].X-points[i-1].X)*f, points[i-1].Y + (points[i].Y-points[i-1].Y)*f)); break; }
      }
      return result.ToArray();
    }
  }
  public static PointF[] RemainingPoints(GraphicsPath clockwisePath, double remainingPercent) {
    // Keep the tail of the clockwise path: the consumed prefix becomes a gap
    // expanding from the upper-right corner. Traversing the tail in reverse
    // paints exactly the same outline without joining across the missing part.
    using (GraphicsPath tail = (GraphicsPath)clockwisePath.Clone()) {
      tail.Reverse(); return ProgressPoints(tail, remainingPercent);
    }
  }
  static double Distance(PointF a, PointF b) { return Math.Sqrt((a.X-b.X)*(a.X-b.X)+(a.Y-b.Y)*(a.Y-b.Y)); }
  void ProviderIcon(Graphics g, Row row, float x, float y, float size, Color ink) {
    float u=size/24f; Image logo; string data=lightTheme?row.lightIcon:row.darkIcon;
    if (row.iconKind=="image" && data!=null && icons.TryGetValue(data,out logo)) {
      using (ImageAttributes attrs=new ImageAttributes()) { ColorMatrix matrix=new ColorMatrix();matrix.Matrix33=.875f;attrs.SetColorMatrix(matrix);g.DrawImage(logo,new Rectangle((int)x,(int)y,(int)size,(int)size),0,0,logo.Width,logo.Height,GraphicsUnit.Pixel,attrs); } return;
    }
    Color color=ink;try { if (!String.IsNullOrEmpty(row.iconColor)) color=ColorTranslator.FromHtml(row.iconColor); } catch {}
    if(lightTheme) color=Color.FromArgb(color.R/2,color.G/2,color.B/2);color=Color.FromArgb(223,color);
    if (row.iconKind=="star") {
      using(GraphicsPath star=new GraphicsPath()) { star.AddBezier(x+12*u,y+u,x+13*u,y+8*u,x+16*u,y+11*u,x+23*u,y+12*u);star.AddBezier(x+23*u,y+12*u,x+16*u,y+13*u,x+13*u,y+16*u,x+12*u,y+23*u);star.AddBezier(x+12*u,y+23*u,x+11*u,y+16*u,x+8*u,y+13*u,x+u,y+12*u);star.AddBezier(x+u,y+12*u,x+8*u,y+11*u,x+11*u,y+8*u,x+12*u,y+u);using(Brush brush=new SolidBrush(color))g.FillPath(brush,star); } return;
    }
    string label=String.IsNullOrEmpty(row.iconText)?"Q":row.iconText;
    using(Font font=new Font("Segoe UI",19*u,FontStyle.Bold,GraphicsUnit.Pixel))using(Brush brush=new SolidBrush(color))using(StringFormat format=new StringFormat{Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Center})g.DrawString(label,font,brush,new RectangleF(x,y,size,size),format);
  }
  void DrawContent(Graphics graphics, int surfaceWidth, int height) {
    float s = Scale(height);
    // Rounded RGB midpoints of the original bright and muted palettes.
    Color ink = lightTheme ? Color.FromArgb(26,26,26) : Color.FromArgb(214,214,218);
    Color outline = lightTheme ? Color.FromArgb(82,82,91) : Color.FromArgb(191,191,197);
    Color muted = lightTheme ? Color.FromArgb(82,82,91) : Color.FromArgb(135,138,149);
    Color warn = lightTheme ? Color.FromArgb(161,98,7) : Color.FromArgb(226,173,48);
    Color danger = lightTheme ? Color.FromArgb(185,28,28) : Color.FromArgb(225,106,106);
    Color track = lightTheme ? Color.FromArgb(28,0,0,0) : Color.FromArgb(31,255,255,255);
    if (hover) {
      using (GraphicsPath path = RoundedRect(new RectangleF(s,2*s,surfaceWidth-2*s,height-4*s),4*s))
      using (Brush brush = new SolidBrush(lightTheme ? Color.FromArgb(12,0,0,0) : Color.FromArgb(15,255,255,255))) graphics.FillPath(brush,path);
    }
    List<List<Row>> groups=Groups();
    bool compact=surfaceWidth < LogicalWidth(false)*s-1;
    bool collapsed=surfaceWidth < LogicalWidth(true)*s-1;
    float iconColumn = (compact ? 24 : 28)*s;
    float moduleWidth = (compact ? 66 : 80)*s;
    float squareSize = (compact ? 20 : 24)*s;
    float top = (height-32*s)/2;
    using (Font labelFont = new Font("Segoe UI",10*s,FontStyle.Regular,GraphicsUnit.Pixel))
    using (Font valueFont = new Font("Consolas",(compact ? 11 : 12)*s,FontStyle.Bold,GraphicsUnit.Pixel))
    using (Font timeFont = new Font("Consolas",(compact ? 9 : 10)*s,FontStyle.Regular,GraphicsUnit.Pixel))
    using (StringFormat center = new StringFormat { Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Center,FormatFlags=StringFormatFlags.NoWrap })
    using (StringFormat left = new StringFormat { Alignment=StringAlignment.Near,LineAlignment=StringAlignment.Center,FormatFlags=StringFormatFlags.NoWrap }) {
      if (state.rows.Length==0) {
        if (picture!=null) graphics.DrawImage(picture,6*s,(height-24*s)/2,24*s,24*s);
        using (Brush b=new SolidBrush(muted)) graphics.DrawString("ViewQuotaWithPet",valueFont,b,new RectangleF(36*s,0,surfaceWidth-36*s,height),left);
        return;
      }
      float baseX=0;
      for (int i=0;i<groups.Count;i++) {
        List<Row> group=groups[i];
        float unit=(collapsed?32:(compact?28:36)+group.Count*(compact?66:80))*s;
        ProviderIcon(graphics,group[0],baseX+2*s,(height-22*s)/2,22*s,ink);
        if (collapsed) { baseX+=unit; continue; }
        for (int j=0;j<group.Count;j++) {
          Row row=group[j]; bool ready=Ready(row);
          float x=baseX+iconColumn+j*moduleWidth;
          RectangleF square=new RectangleF(x+(compact ? 1 : 2)*s,top+2*s,squareSize,squareSize);
          Color quota=ready ? row.remainingPercent<20 ? danger : row.remainingPercent<=50 ? warn : outline : track;
          Color number=ready ? row.remainingPercent<20 ? danger : row.remainingPercent<=50 ? warn : ink : muted;
          using (GraphicsPath path=QuotaPath(square,5*s)) {
            using (Pen pen=new Pen(track,2*s)) graphics.DrawPath(pen,path);
            if (ready) {
              PointF[] points=RemainingPoints(path,row.remainingPercent.Value);
              if (points.Length>1) using (Pen pen=new Pen(quota,2*s)) { pen.LineJoin=LineJoin.Round; graphics.DrawLines(pen,points); }
            }
          }
          using (Brush b=new SolidBrush(muted)) graphics.DrawString(row.windowLabel,labelFont,b,square,center);
          float valueX=square.Right+(compact ? 2 : 4)*s, valueWidth=x+moduleWidth-(compact ? 2 : 3)*s-valueX;
          if (ready) {
            using (Brush b=new SolidBrush(number)) graphics.DrawString(Math.Round(row.remainingPercent.Value)+"%",valueFont,b,new RectangleF(valueX,top,valueWidth,15*s),left);
            using (Brush b=new SolidBrush(muted)) graphics.DrawString(row.countdown,timeFont,b,new RectangleF(valueX,top+14*s,valueWidth,13*s),left);
          } else if (row.loading) {
            float diameter=14*s;
            RectangleF ring=new RectangleF(valueX+(valueWidth-diameter)/2,top+6*s,diameter,diameter);
            float angle=(float)((System.Diagnostics.Stopwatch.GetTimestamp()/(double)System.Diagnostics.Stopwatch.Frequency%1.0)*360);
            using (Pen pen=new Pen(lightTheme ? Color.FromArgb(68,108,185) : Color.FromArgb(112,155,208),2*s)) {
              pen.StartCap=LineCap.Round; pen.EndCap=LineCap.Round; graphics.DrawArc(pen,ring,angle,270);
            }
          } else using (Brush b=new SolidBrush(row.parseError ? danger : muted)) graphics.DrawString(row.parseError ? "error" : "—",valueFont,b,new RectangleF(valueX,top,valueWidth,27*s),center);
          RectangleF bar=new RectangleF(x+2*s,top+30*s,moduleWidth-6*s,2*s);
          using (Brush b=new SolidBrush(lightTheme ? Color.FromArgb(20,0,0,0) : Color.FromArgb(20,255,255,255))) graphics.FillRectangle(b,bar);
          if (ready) using (Brush b=new SolidBrush(Color.FromArgb(95,98,110))) graphics.FillRectangle(b,bar.X,bar.Y,bar.Width*(float)(row.timePercent.Value/100),bar.Height);
        }
        if (i+1<groups.Count) using (Pen pen=new Pen(track,s)) graphics.DrawLine(pen,baseX+unit-2*s,top,baseX+unit-2*s,top+32*s);
        baseX+=unit;
      }
    }
  }
  protected override void OnPaintBackground(PaintEventArgs e) { }
  protected override void OnPaint(PaintEventArgs e) { }
  protected override void Dispose(bool disposing) {
    if (disposing) { animationTimer.Dispose(); tooltip.Dispose(); if (picture != null) picture.Dispose(); foreach(Image image in icons.Values) image.Dispose(); icons.Clear(); }
    base.Dispose(disposing);
  }
  [STAThread] public static void Run() {
    SetProcessDPIAware();
    Application.EnableVisualStyles();
    State pending = new State();
    bool ended = false;
    object gate = new object();
    Thread reader = new Thread(delegate() {
      // Keep input and UI serializers separate; JavaScriptSerializer instances are not thread-safe.
      JavaScriptSerializer inputJson = new JavaScriptSerializer();
      try { string line; while ((line = Console.ReadLine()) != null) {
        try {
          if(line.Length>4*1024*1024)throw new ArgumentException();
          State next = inputJson.Deserialize<State>(line);
          if (next == null || next.rows == null || next.rows.Length > 256 || next.strings == null) throw new ArgumentException();
          for (int i = 0; i < next.rows.Length; i++) {
            Row row = next.rows[i];
            if (row==null || row.label==null || row.label.Length>256 || String.IsNullOrEmpty(row.providerId) || row.providerId.Length>64 || String.IsNullOrEmpty(row.period) || row.period.Length>64 || String.IsNullOrEmpty(row.windowLabel) || row.windowLabel.Length>16) throw new ArgumentException();
            for(int j=0;j<i;j++) if(next.rows[j].providerId==row.providerId && next.rows[j].period==row.period) throw new ArgumentException();
            if(i>0 && next.rows[i-1].providerId!=row.providerId) for(int j=0;j<i;j++) if(next.rows[j].providerId==row.providerId) throw new ArgumentException();
            foreach (double? value in new double?[] { row.remainingPercent, row.timePercent })
              if (value.HasValue && (Double.IsNaN(value.Value) || Double.IsInfinity(value.Value) || value.Value < 0 || value.Value > 100)) throw new ArgumentException();
            if (row.countdown != null && !System.Text.RegularExpressions.Regex.IsMatch(row.countdown, @"^(<1m|\d+d \d+h|\d+h \d+m|\d+m)$")) throw new ArgumentException();
          }
          Labels defaults = new Labels();
          next.strings.hint = next.strings.hint ?? defaults.hint;
          next.strings.remaining = next.strings.remaining ?? defaults.remaining;
          next.strings.unavailable = next.strings.unavailable ?? defaults.unavailable;
          next.strings.stale = next.strings.stale ?? defaults.stale;
          next.strings.loading = next.strings.loading ?? defaults.loading;
          // Validate the only format string before it reaches the UI thread.
          String.Format(next.strings.remaining, 0);
          lock (gate) { pending = next; }
        } catch {
          // A malformed update must not remove a healthy widget or stop future updates.
          // Do not echo the payload or exception, which could include user data.
          Console.WriteLine("{\"type\":\"input-error\"}"); Console.Out.Flush();
        }
      } } catch { } finally { lock (gate) { ended = true; } }
    });
    reader.IsBackground = true; reader.Start();
    QuotaTaskbar widget = null;
    State applied = null;
    using (System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer()) {
      timer.Interval = 500;
      timer.Tick += delegate {
        State next; bool exit; lock (gate) { next = pending; exit = ended; }
        if (exit) { if (widget != null) widget.Dispose(); Application.ExitThread(); return; }
        IntPtr parent = FindWindow("Shell_TrayWnd", null);
        if (parent == IntPtr.Zero) { if (widget != null) { widget.Dispose(); widget = null; } return; }
        if (widget == null || widget.IsDisposed || !IsWindow(widget.Handle) || widget.taskbar != parent) {
          if (widget != null) widget.Dispose();
          widget = new QuotaTaskbar(parent); IntPtr handle = widget.Handle;
          SetWindowLong(handle, -16, 0x40000000 | 0x04000000);
          SetParent(handle, parent); applied = null;
        }
        if (!Object.ReferenceEquals(applied, next)) { widget.UpdateState(next); applied = next; }
        else widget.Position();
      };
      timer.Start(); Application.Run();
      if (widget != null) widget.Dispose();
    }
  }
}
