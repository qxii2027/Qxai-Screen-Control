// QxAI background input helper (MIT).
//
// Drives windows that are NOT on the active desktop by posting messages to
// their HWNDs. It never calls SendInput, mouse_event, SetCursorPos or
// SetForegroundWindow, so the user's pointer, keyboard focus and foreground
// window are untouched.
//
// Build (64-bit .NET Framework, present on every Windows 10/11 install):
//   C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe ^
//     /out:NativeInput.exe /r:System.Drawing.dll NativeInput.cs
//
// Protocol: one command per process, tab-separated snapshot file, exit code
// tells the caller what happened (see Err()).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

static class Native
{
    public const uint WM_KEYDOWN = 0x0100;
    public const uint WM_KEYUP = 0x0101;
    public const uint WM_CHAR = 0x0102;
    public const uint WM_MOUSEMOVE = 0x0200;
    public const uint WM_LBUTTONDOWN = 0x0201;
    public const uint WM_LBUTTONUP = 0x0202;
    public const uint WM_LBUTTONDBLCLK = 0x0203;
    public const uint WM_RBUTTONDOWN = 0x0204;
    public const uint WM_RBUTTONUP = 0x0205;
    public const uint WM_RBUTTONDBLCLK = 0x0206;
    public const uint WM_MBUTTONDOWN = 0x0207;
    public const uint WM_MBUTTONUP = 0x0208;
    public const uint WM_MBUTTONDBLCLK = 0x0209;
    public const uint WM_MOUSEWHEEL = 0x020A;
    public const uint WM_SETCURSOR = 0x0020;
    public const uint WM_SYSCOMMAND = 0x0112;
    public const uint WM_GETTEXT = 0x000D;
    public const uint WM_COPY = 0x0301;
    public const uint WM_PASTE = 0x0302;
    public const uint WM_CUT = 0x0303;
    public const uint WM_UNDO = 0x0304;
    public const uint EM_SETSEL = 0x00B1;
    public const uint SC_CLOSE = 0xF060;

    public const int GWL_EXSTYLE = -20;
    public const long WS_EX_TRANSPARENT = 0x00000020;
    public const long WS_EX_TOOLWINDOW = 0x00000080;
    public const long WS_EX_NOACTIVATE = 0x08000000;

    public const uint CWP_SKIPINVISIBLE = 0x0001;
    public const uint CWP_SKIPDISABLED = 0x0002;
    public const uint CWP_SKIPTRANSPARENT = 0x0004;

    public const int DWMWA_CLOAKED = 14;

    public const int SM_CXSCREEN = 0;
    public const int SM_CYSCREEN = 1;

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct GUITHREADINFO
    {
        public int cbSize;
        public int flags;
        public IntPtr hwndActive;
        public IntPtr hwndFocus;
        public IntPtr hwndCapture;
        public IntPtr hwndMenuOwner;
        public IntPtr hwndMoveSize;
        public IntPtr hwndCaret;
        public RECT rcCaret;
    }

    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumChildWindows(IntPtr parent, EnumWindowsProc callback, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool IsChild(IntPtr parent, IntPtr child);

    [DllImport("user32.dll")]
    public static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder name, int max);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint msg, IntPtr wParam,
        StringBuilder lParam, uint flags, uint timeout, out IntPtr result);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

    [DllImport("user32.dll")]
    public static extern bool GetGUIThreadInfo(uint threadId, ref GUITHREADINFO info);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern bool ScreenToClient(IntPtr hWnd, ref POINT point);

    [DllImport("user32.dll")]
    public static extern IntPtr ChildWindowFromPointEx(IntPtr hWnd, POINT point, uint flags);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern int GetSystemMetrics(int index);

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdc, uint flags);

    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);

    [DllImport("gdi32.dll")]
    public static extern bool SetViewportOrgEx(IntPtr hdc, int x, int y, IntPtr oldPoint);
}

sealed class Win
{
    public IntPtr Hwnd;
    public uint Pid;
    public Native.RECT Rect;
    public string ClassName = "";
    public string Title = "";
    public IntPtr Focus;
}

static class Program
{
    const string Header = "QxAI-BG1";
    static readonly string[] ShellClasses = {
        "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd",
        "Windows.UI.Core.CoreWindow", "MultitaskingViewFrame", "ForegroundStaging"
    };

    static int Main(string[] args)
    {
        Native.SetProcessDPIAware();
        if (args.Length == 0)
        {
            Console.Error.WriteLine("usage: NativeInput <snapshot|click|type|key|scroll|drag|panorama|info> ...");
            return 2;
        }
        var options = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        for (int i = 1; i < args.Length - 1; i += 2)
        {
            string key = args[i];
            if (key.StartsWith("-")) key = key.Substring(1);
            options[key] = args[i + 1];
        }
        try
        {
            switch (args[0].ToLowerInvariant())
            {
                case "snapshot": return Snapshot(options);
                case "click": return Click(options);
                case "type": return TypeText(options);
                case "key": return Key(options);
                case "scroll": return Scroll(options);
                case "drag": return Drag(options);
                case "panorama": return Panorama(options);
                case "info": return Info(options);
                default:
                    Console.Error.WriteLine("unknown command " + args[0]);
                    return 2;
            }
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("ERR internal " + ex.GetType().Name + ": " + ex.Message);
            return 9;
        }
    }

    static string Opt(Dictionary<string, string> o, string key, string fallback)
    {
        string value;
        return o.TryGetValue(key, out value) ? value : fallback;
    }

    static int OptInt(Dictionary<string, string> o, string key, int fallback)
    {
        string raw;
        int value;
        return o.TryGetValue(key, out raw) && int.TryParse(raw, out value) ? value : fallback;
    }

    static int Err(int code, string message)
    {
        Console.Error.WriteLine("ERR " + code + " " + message);
        return code;
    }

    // ---------------------------------------------------------------- snapshot

    static int Snapshot(Dictionary<string, string> o)
    {
        string outputPath = Opt(o, "Out", "");
        if (string.IsNullOrWhiteSpace(outputPath)) return Err(2, "snapshot needs -Out");
        uint self = (uint)Process.GetCurrentProcess().Id;
        uint exclude = (uint)Math.Max(0, OptInt(o, "ExcludePid", 0));
        var windows = new List<Win>();
        Native.EnumWindows(delegate(IntPtr hwnd, IntPtr unused)
        {
            if (!Native.IsWindowVisible(hwnd)) return true;
            Native.RECT rect;
            if (!Native.GetWindowRect(hwnd, out rect)) return true;
            if (rect.Right - rect.Left < 2 || rect.Bottom - rect.Top < 2) return true;

            int cloaked;
            if (Native.DwmGetWindowAttribute(hwnd, Native.DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0)
                return true;

            uint pid;
            Native.GetWindowThreadProcessId(hwnd, out pid);
            if (pid == self) return true;
            if (exclude != 0 && pid == exclude) return true;

            var cls = new StringBuilder(256);
            Native.GetClassName(hwnd, cls, cls.Capacity);
            string className = cls.ToString();
            for (int i = 0; i < ShellClasses.Length; i++)
                if (string.Equals(className, ShellClasses[i], StringComparison.OrdinalIgnoreCase)) return true;

            var w = new Win();
            w.Hwnd = hwnd;
            w.Pid = pid;
            w.Rect = rect;
            w.ClassName = className;
            w.Title = WindowTitle(hwnd);
            w.Focus = ThreadFocus(hwnd);
            windows.Add(w);
            return true;
        }, IntPtr.Zero);

        if (windows.Count == 0) return Err(5, "no visible windows on this desktop");

        IntPtr foreground = Native.GetForegroundWindow();
        uint fgPid;
        Native.GetWindowThreadProcessId(foreground, out fgPid);
        if (foreground == IntPtr.Zero || fgPid == self || (exclude != 0 && fgPid == exclude))
            foreground = IntPtr.Zero;

        // The flow's typing target: the focused control of the app the user was
        // last in. When our overlay is foreground, take the topmost real window.
        IntPtr focus = IntPtr.Zero;
        IntPtr top = IntPtr.Zero;
        if (foreground != IntPtr.Zero)
        {
            top = foreground;
            focus = FocusedDescendant(foreground);
            if (focus == IntPtr.Zero) focus = ThreadFocus(foreground);
            if (focus == IntPtr.Zero) focus = foreground;
        }
        else
        {
            // Our overlay was foreground when the flow started. Prefer the
            // topmost app-sized window; skip tooltips and tiny helper windows.
            for (int i = 0; i < windows.Count; i++)
            {
                var w = windows[i];
                int width = w.Rect.Right - w.Rect.Left;
                int height = w.Rect.Bottom - w.Rect.Top;
                if (width < 200 || height < 120) continue;
                if (w.ClassName.IndexOf("ToolTip", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                top = w.Hwnd;
                focus = FocusedDescendant(top);
                if (focus == IntPtr.Zero) focus = w.Focus;
                if (focus == IntPtr.Zero) focus = top;
                break;
            }
            if (top == IntPtr.Zero && windows.Count > 0)
            {
                top = windows[0].Hwnd;
                focus = windows[0].Focus;
                if (focus == IntPtr.Zero) focus = top;
            }
        }

        var text = new StringBuilder();
        text.Append("V1\n");
        text.Append("FG\t").Append(foreground.ToInt64()).Append('\n');
        text.Append("FOCUS\t").Append(focus.ToInt64()).Append('\n');
        text.Append("TOP\t").Append(top.ToInt64()).Append('\n');
        foreach (var w in windows)
        {
            text.Append("W\t")
                .Append(w.Hwnd.ToInt64()).Append('\t')
                .Append(w.Pid).Append('\t')
                .Append(w.Rect.Left).Append('\t')
                .Append(w.Rect.Top).Append('\t')
                .Append(w.Rect.Right).Append('\t')
                .Append(w.Rect.Bottom).Append('\t')
                .Append(Clean(w.ClassName)).Append('\t')
                .Append(Clean(w.Title)).Append('\t')
                .Append(w.Focus.ToInt64()).Append('\n');
        }
        File.WriteAllText(outputPath, text.ToString(), new UTF8Encoding(false));

        Console.WriteLine("SNAPSHOT " + windows.Count + " windows foreground=" + foreground.ToInt64()
            + " focus=" + focus.ToInt64());
        for (int i = 0; i < Math.Min(windows.Count, 8); i++)
        {
            var w = windows[i];
            Console.WriteLine("WIN " + w.Hwnd.ToInt64() + " [" + w.Rect.Left + "," + w.Rect.Top + ","
                + w.Rect.Right + "," + w.Rect.Bottom + "] " + w.ClassName + " | " + Clean(w.Title));
        }
        return 0;
    }

    static string WindowTitle(IntPtr hwnd)
    {
        var sb = new StringBuilder(512);
        IntPtr result;
        Native.SendMessageTimeout(hwnd, Native.WM_GETTEXT, (IntPtr)sb.Capacity, sb,
            0x0002 /* SMTO_ABORTIFHUNG */, 60, out result);
        return sb.ToString();
    }

    static IntPtr ThreadFocus(IntPtr hwnd)
    {
        uint pid;
        uint thread = Native.GetWindowThreadProcessId(hwnd, out pid);
        var info = new Native.GUITHREADINFO();
        info.cbSize = Marshal.SizeOf(typeof(Native.GUITHREADINFO));
        if (!Native.GetGUIThreadInfo(thread, ref info)) return IntPtr.Zero;
        return info.hwndFocus;
    }

    /// <summary>
    /// Finds the focused child of a top-level window, walking the UI threads of
    /// every descendant (WebView2/Chromium renderers run on their own thread).
    /// Posting WM_CHAR to the frame alone silently no-ops for embedded editors.
    /// </summary>
    static IntPtr FocusedDescendant(IntPtr parent)
    {
        if (parent == IntPtr.Zero || !Native.IsWindow(parent)) return IntPtr.Zero;
        var threads = new List<uint>();
        uint pid;
        uint parentThread = Native.GetWindowThreadProcessId(parent, out pid);
        if (parentThread != 0) threads.Add(parentThread);

        Native.EnumChildWindows(parent, delegate(IntPtr child, IntPtr unused)
        {
            uint childPid;
            uint thread = Native.GetWindowThreadProcessId(child, out childPid);
            if (thread != 0 && !threads.Contains(thread)) threads.Add(thread);
            return true;
        }, IntPtr.Zero);

        IntPtr best = IntPtr.Zero;
        int bestDepth = -1;
        for (int t = 0; t < threads.Count; t++)
        {
            var info = new Native.GUITHREADINFO();
            info.cbSize = Marshal.SizeOf(typeof(Native.GUITHREADINFO));
            if (!Native.GetGUIThreadInfo(threads[t], ref info)) continue;
            IntPtr focused = info.hwndFocus;
            if (focused == IntPtr.Zero || focused == parent) continue;
            if (!Native.IsChild(parent, focused)) continue;

            int depth = 0;
            IntPtr current = focused;
            while (current != parent && depth < 64)
            {
                IntPtr next = GetParent(current);
                if (next == IntPtr.Zero) break;
                depth++;
                current = next;
            }
            if (current == parent && depth > bestDepth)
            {
                bestDepth = depth;
                best = focused;
            }
        }
        return best;
    }

    static string Clean(string value)
    {
        if (string.IsNullOrEmpty(value)) return "";
        return value.Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' ');
    }

    // ------------------------------------------------------------- snapshot IO

    sealed class Snap
    {
        public IntPtr Foreground;
        public IntPtr Focus;
        public IntPtr Top;
        public List<Win> Windows = new List<Win>();
        public string Path;
    }

    static Snap Load(Dictionary<string, string> o)
    {
        string path = Opt(o, "Snapshot", "");
        if (string.IsNullOrWhiteSpace(path)) throw new InvalidOperationException("missing -Snapshot");
        if (!File.Exists(path)) throw new InvalidOperationException("snapshot file not found: " + path);
        var snap = new Snap();
        snap.Path = path;
        var lines = File.ReadAllLines(path, Encoding.UTF8);
        foreach (var line in lines)
        {
            var parts = line.Split('\t');
            if (parts.Length == 0) continue;
            if (parts[0] == "FG" && parts.Length >= 2) snap.Foreground = new IntPtr(long.Parse(parts[1]));
            else if (parts[0] == "FOCUS" && parts.Length >= 2) snap.Focus = new IntPtr(long.Parse(parts[1]));
            else if (parts[0] == "TOP" && parts.Length >= 2) snap.Top = new IntPtr(long.Parse(parts[1]));
            else if (parts[0] == "W" && parts.Length >= 10)
            {
                var w = new Win();
                w.Hwnd = new IntPtr(long.Parse(parts[1]));
                w.Pid = uint.Parse(parts[2]);
                w.Rect.Left = int.Parse(parts[3]);
                w.Rect.Top = int.Parse(parts[4]);
                w.Rect.Right = int.Parse(parts[5]);
                w.Rect.Bottom = int.Parse(parts[6]);
                w.ClassName = parts[7];
                w.Title = parts[8];
                w.Focus = new IntPtr(long.Parse(parts[9]));
                snap.Windows.Add(w);
            }
        }
        if (snap.Windows.Count == 0) throw new InvalidOperationException("snapshot has no windows");
        return snap;
    }

    static void SaveFocus(Snap snap, IntPtr top, IntPtr focus)
    {
        snap.Top = top;
        snap.Focus = focus;
        try
        {
            var text = new StringBuilder();
            text.Append("V1\nFG\t").Append(snap.Foreground.ToInt64()).Append("\nFOCUS\t")
                .Append(focus.ToInt64()).Append("\nTOP\t").Append(top.ToInt64()).Append('\n');
            foreach (var w in snap.Windows)
            {
                text.Append("W\t").Append(w.Hwnd.ToInt64()).Append('\t').Append(w.Pid).Append('\t')
                    .Append(w.Rect.Left).Append('\t').Append(w.Rect.Top).Append('\t')
                    .Append(w.Rect.Right).Append('\t').Append(w.Rect.Bottom).Append('\t')
                    .Append(Clean(w.ClassName)).Append('\t').Append(Clean(w.Title)).Append('\t')
                    .Append(w.Focus.ToInt64()).Append('\n');
            }
            File.WriteAllText(snap.Path, text.ToString(), new UTF8Encoding(false));
        }
        catch
        {
            // The snapshot is a cache; failing to refresh it must not fail the action.
        }
    }

    // ------------------------------------------------------------- hit testing

    static bool Contains(Native.RECT r, int x, int y)
    {
        return x >= r.Left && x < r.Right && y >= r.Top && y < r.Bottom;
    }

    static Win WindowAt(Snap snap, int x, int y)
    {
        for (int i = 0; i < snap.Windows.Count; i++)
        {
            var w = snap.Windows[i];
            if (!Native.IsWindow(w.Hwnd)) continue;
            if (Contains(w.Rect, x, y)) return w;
        }
        return null;
    }

    static IntPtr DeepestAt(IntPtr top, int screenX, int screenY)
    {
        IntPtr target = top;
        for (int depth = 0; depth < 24; depth++)
        {
            var point = new Native.POINT();
            point.X = screenX;
            point.Y = screenY;
            if (!Native.ScreenToClient(target, ref point)) break;
            IntPtr child = Native.ChildWindowFromPointEx(target, point,
                Native.CWP_SKIPINVISIBLE | Native.CWP_SKIPTRANSPARENT);
            if (child == IntPtr.Zero || child == target) break;
            target = child;
        }
        return target;
    }

    static bool Post(IntPtr hwnd, uint msg, long wparam, long lparam)
    {
        return Native.PostMessage(hwnd, msg, new IntPtr(wparam), new IntPtr(lparam));
    }

    // ------------------------------------------------------------------ click

    static int Click(Dictionary<string, string> o)
    {
        Snap snap;
        try { snap = Load(o); } catch (Exception ex) { return Err(5, ex.Message); }
        int x = OptInt(o, "X", -1);
        int y = OptInt(o, "Y", -1);
        if (x < 0 || y < 0) return Err(2, "click needs -X/-Y screen pixels");
        string button = Opt(o, "Button", "left").ToLowerInvariant();
        int clicks = Math.Max(1, Math.Min(2, OptInt(o, "Clicks", 1)));

        Win win = WindowAt(snap, x, y);
        if (win == null) return Err(4, "no automation window at " + x + "," + y);

        IntPtr target = DeepestAt(win.Hwnd, x, y);
        var client = new Native.POINT();
        client.X = x;
        client.Y = y;
        Native.ScreenToClient(target, ref client);
        long lp = ((long)(client.Y & 0xFFFF) << 16) | (long)(client.X & 0xFFFF);

        uint down, up, dbl;
        long downFlag;
        if (button == "right") { down = Native.WM_RBUTTONDOWN; up = Native.WM_RBUTTONUP; dbl = Native.WM_RBUTTONDBLCLK; downFlag = 0x0002; }
        else if (button == "middle") { down = Native.WM_MBUTTONDOWN; up = Native.WM_MBUTTONUP; dbl = Native.WM_MBUTTONDBLCLK; downFlag = 0x0010; }
        else { down = Native.WM_LBUTTONDOWN; up = Native.WM_LBUTTONUP; dbl = Native.WM_LBUTTONDBLCLK; downFlag = 0x0001; }

        Post(target, Native.WM_MOUSEMOVE, 0, lp);
        bool delivered;
        if (clicks == 2)
        {
            delivered = Post(target, down, downFlag, lp);
            Post(target, up, 0, lp);
            Post(target, dbl, downFlag, lp);
            Post(target, up, 0, lp);
        }
        else
        {
            delivered = Post(target, down, downFlag, lp);
            Post(target, up, 0, lp);
        }
        if (!delivered)
        {
            return Err(7, "PostMessage failed; target may be elevated or gone");
        }

        // A posted click updates the app's internal focus on its own thread.
        IntPtr focus = FocusedDescendant(win.Hwnd);
        if (focus == IntPtr.Zero) focus = ThreadFocus(target);
        if (focus == IntPtr.Zero) focus = ThreadFocus(win.Hwnd);
        SaveFocus(snap, win.Hwnd, focus);

        Console.WriteLine("CLICK hwnd=" + target.ToInt64() + " top=" + win.Hwnd.ToInt64()
            + " client=" + client.X + "," + client.Y + " button=" + button + " clicks=" + clicks);
        return 0;
    }

    // ------------------------------------------------------------------- type

    static IntPtr TypeTarget(Snap snap)
    {
        if (snap.Top != IntPtr.Zero && Native.IsWindow(snap.Top))
        {
            IntPtr focused = FocusedDescendant(snap.Top);
            if (focused != IntPtr.Zero) return focused;
            if (snap.Focus != IntPtr.Zero && Native.IsWindow(snap.Focus)
                && (snap.Focus == snap.Top || Native.IsChild(snap.Top, snap.Focus)))
                return snap.Focus;
            return snap.Top;
        }
        if (snap.Focus != IntPtr.Zero && Native.IsWindow(snap.Focus)) return snap.Focus;
        for (int i = 0; i < snap.Windows.Count; i++)
        {
            var w = snap.Windows[i];
            IntPtr focused = FocusedDescendant(w.Hwnd);
            if (focused != IntPtr.Zero) return focused;
            if (w.Focus != IntPtr.Zero && Native.IsWindow(w.Focus)) return w.Focus;
            if (Native.IsWindow(w.Hwnd)) return w.Hwnd;
        }
        return IntPtr.Zero;
    }

    static int TypeText(Dictionary<string, string> o)
    {
        Snap snap;
        try { snap = Load(o); } catch (Exception ex) { return Err(5, ex.Message); }
        string b64 = Opt(o, "TextB64", "");
        if (b64.Length == 0) return 0;
        string text = Encoding.UTF8.GetString(Convert.FromBase64String(b64));
        IntPtr target = TypeTarget(snap);
        if (target == IntPtr.Zero) return Err(5, "no typing target window");

        int sent = 0;
        for (int i = 0; i < text.Length; i++)
        {
            char c = text[i];
            if (c == '\r') continue;
            if (c == '\n') { PressVk(target, 0x0D); }
            else if (c == '\t') { PressVk(target, 0x09); }
            else { Post(target, Native.WM_CHAR, c, 1); }
            sent++;
            System.Threading.Thread.Sleep(4);
        }
        Console.WriteLine("TYPE hwnd=" + target.ToInt64() + " chars=" + sent);
        return 0;
    }

    static void PressVk(IntPtr target, int vk)
    {
        int scan = (int)MapVirtualKey((uint)vk, 0);
        long down = 1 | ((long)scan << 16);
        long up = down | 0xC0000000L;
        Post(target, Native.WM_KEYDOWN, vk, down);
        System.Threading.Thread.Sleep(12);
        Post(target, Native.WM_KEYUP, vk, up);
    }

    [DllImport("user32.dll")]
    static extern uint MapVirtualKey(uint code, uint mapType);

    // -------------------------------------------------------------------- key

    static int VkFor(string token)
    {
        switch (token)
        {
            case "enter": case "return": return 0x0D;
            case "esc": case "escape": return 0x1B;
            case "tab": return 0x09;
            case "space": return 0x20;
            case "backspace": return 0x08;
            case "delete": case "del": return 0x2E;
            case "insert": case "ins": return 0x2D;
            case "home": return 0x24;
            case "end": return 0x23;
            case "pageup": case "pgup": return 0x21;
            case "pagedown": case "pgdn": return 0x22;
            case "up": return 0x26;
            case "down": return 0x28;
            case "left": return 0x25;
            case "right": return 0x27;
            case "apps": case "menu": return 0x5D;
            case "plus": case "equal": return 0xBB;
            case "minus": return 0xBD;
            case "comma": return 0xBC;
            case "period": case "dot": return 0xBE;
            case "slash": return 0xBF;
            case "backslash": return 0xDC;
            case "semicolon": return 0xBA;
            case "quote": return 0xDE;
            case "backtick": case "grave": return 0xC0;
            case "leftbracket": return 0xDB;
            case "rightbracket": return 0xDD;
            default:
                if (token.Length == 1)
                {
                    char ch = char.ToUpperInvariant(token[0]);
                    if ((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9')) return ch;
                }
                if (token.Length >= 2 && token[0] == 'f')
                {
                    int n;
                    if (int.TryParse(token.Substring(1), out n) && n >= 1 && n <= 24) return 0x70 + n - 1;
                }
                return 0;
        }
    }

    static int Key(Dictionary<string, string> o)
    {
        Snap snap;
        try { snap = Load(o); } catch (Exception ex) { return Err(5, ex.Message); }
        string keys = Opt(o, "Keys", "").Trim().ToLowerInvariant();
        if (keys.Length == 0) return Err(2, "key needs -Keys");

        var parts = new List<string>(keys.Split('+'));
        var mods = new List<string>();
        int vk = 0;
        foreach (var raw in parts)
        {
            string token = raw.Trim();
            if (token.Length == 0) continue;
            if (token == "ctrl" || token == "control") { mods.Add("ctrl"); continue; }
            if (token == "shift") { mods.Add("shift"); continue; }
            if (token == "alt") { mods.Add("alt"); continue; }
            if (token == "win" || token == "windows" || token == "meta") { mods.Add("win"); continue; }
            vk = VkFor(token);
            if (vk == 0) return Err(3, "unknown key token: " + token);
        }

        IntPtr target = TypeTarget(snap);
        if (target == IntPtr.Zero) return Err(5, "no key target window");

        if (mods.Count == 0)
        {
            PressVk(target, vk);
            Console.WriteLine("KEY hwnd=" + target.ToInt64() + " vk=" + vk);
            return 0;
        }

        // Posted key messages carry no real modifier state, so shortcuts that
        // read GetKeyState would misfire. Map the ones with message equivalents;
        // refuse the rest instead of touching the user's real keyboard.
        if (mods.Count == 1 && mods[0] == "ctrl")
        {
            uint msg = 0;
            switch (vk)
            {
                case 0x41: msg = Native.EM_SETSEL; break;   // A
                case 0x43: msg = Native.WM_COPY; break;     // C
                case 0x56: msg = Native.WM_PASTE; break;    // V
                case 0x58: msg = Native.WM_CUT; break;      // X
                case 0x5A: msg = Native.WM_UNDO; break;     // Z
            }
            if (msg != 0)
            {
                long wp = msg == Native.EM_SETSEL ? 0 : 0;
                long lp = msg == Native.EM_SETSEL ? -1 : 0;
                Post(target, msg, wp, lp);
                Console.WriteLine("KEY hwnd=" + target.ToInt64() + " msg=0x" + msg.ToString("X"));
                return 0;
            }
        }
        if (mods.Count == 1 && mods[0] == "alt" && vk == 0x73) // Alt+F4
        {
            Win win = null;
            for (int i = 0; i < snap.Windows.Count; i++)
            {
                IntPtr root = snap.Windows[i].Hwnd;
                if (root == target || IsAncestor(root, target)) { win = snap.Windows[i]; break; }
            }
            if (win != null) Post(win.Hwnd, Native.WM_SYSCOMMAND, Native.SC_CLOSE, 0);
            Console.WriteLine("KEY close window");
            return 0;
        }
        return Err(3, "background mode cannot press " + keys
            + "; use plain keys or ctrl+a/c/v/x/z, or disable isolation");
    }

    static bool IsAncestor(IntPtr ancestor, IntPtr child)
    {
        IntPtr current = child;
        for (int i = 0; i < 24 && current != IntPtr.Zero; i++)
        {
            if (current == ancestor) return true;
            current = GetParent(current);
        }
        return false;
    }

    [DllImport("user32.dll")]
    static extern IntPtr GetParent(IntPtr hwnd);

    // ----------------------------------------------------------------- scroll

    static int Scroll(Dictionary<string, string> o)
    {
        Snap snap;
        try { snap = Load(o); } catch (Exception ex) { return Err(5, ex.Message); }
        int x = OptInt(o, "X", -1);
        int y = OptInt(o, "Y", -1);
        int amount = OptInt(o, "Amount", 3);
        Win win = x >= 0 && y >= 0 ? WindowAt(snap, x, y) : null;
        if (win == null) win = FirstWindow(snap);
        if (win == null) return Err(5, "no window to scroll");
        IntPtr target = x >= 0 && y >= 0 ? DeepestAt(win.Hwnd, x, y) : win.Hwnd;
        if (x < 0 || y < 0) { x = win.Rect.Left + 20; y = win.Rect.Top + 20; }

        long delta = Math.Max(-20, Math.Min(20, amount)) * 120L;
        long wp = (delta << 16) & 0xFFFF0000L;
        long lp = ((long)(y & 0xFFFF) << 16) | (long)(x & 0xFFFF);
        Post(target, Native.WM_MOUSEWHEEL, wp, lp);
        Console.WriteLine("SCROLL hwnd=" + target.ToInt64() + " amount=" + amount);
        return 0;
    }

    static Win FirstWindow(Snap snap)
    {
        return snap.Windows.Count > 0 ? snap.Windows[0] : null;
    }

    // ------------------------------------------------------------------- drag

    static int Drag(Dictionary<string, string> o)
    {
        Snap snap;
        try { snap = Load(o); } catch (Exception ex) { return Err(5, ex.Message); }
        int fx = OptInt(o, "X", -1), fy = OptInt(o, "Y", -1);
        int tx = OptInt(o, "ToX", -1), ty = OptInt(o, "ToY", -1);
        int duration = Math.Max(80, Math.Min(3000, OptInt(o, "Duration", 320)));
        if (fx < 0 || fy < 0 || tx < 0 || ty < 0) return Err(2, "drag needs -X/-Y/-ToX/-ToY");

        Win from = WindowAt(snap, fx, fy);
        Win to = WindowAt(snap, tx, ty);
        if (from == null || to == null) return Err(4, "no automation window at the drag points");
        if (from.Hwnd != to.Hwnd) return Err(6, "cross-window drag is not supported in background mode");

        IntPtr target = DeepestAt(from.Hwnd, fx, fy);
        Post(target, Native.WM_MOUSEMOVE, 0, Lp(target, fx, fy));
        Post(target, Native.WM_LBUTTONDOWN, 1, Lp(target, fx, fy));
        int steps = Math.Max(8, Math.Min(120, duration / 16));
        for (int i = 1; i <= steps; i++)
        {
            double t = (double)i / steps;
            int x = (int)Math.Round(fx + (tx - fx) * t);
            int y = (int)Math.Round(fy + (ty - fy) * t);
            Post(target, Native.WM_MOUSEMOVE, 1, Lp(target, x, y));
            System.Threading.Thread.Sleep(Math.Max(2, duration / steps));
        }
        Post(target, Native.WM_LBUTTONUP, 0, Lp(target, tx, ty));
        Console.WriteLine("DRAG hwnd=" + target.ToInt64() + " steps=" + steps);
        return 0;
    }

    static long Lp(IntPtr hwnd, int x, int y)
    {
        var point = new Native.POINT();
        point.X = x;
        point.Y = y;
        Native.ScreenToClient(hwnd, ref point);
        return ((long)(point.Y & 0xFFFF) << 16) | (long)(point.X & 0xFFFF);
    }

    // --------------------------------------------------------------- panorama

    static int Panorama(Dictionary<string, string> o)
    {
        Snap snap;
        try { snap = Load(o); } catch (Exception ex) { return Err(5, ex.Message); }
        string output = Opt(o, "Out", "");
        if (string.IsNullOrWhiteSpace(output)) return Err(2, "panorama needs -Out");

        int screenW = Native.GetSystemMetrics(Native.SM_CXSCREEN);
        int screenH = Native.GetSystemMetrics(Native.SM_CYSCREEN);
        if (screenW <= 0 || screenH <= 0) return Err(5, "cannot read screen size");

        using (var bmp = new Bitmap(screenW, screenH, PixelFormat.Format24bppRgb))
        {
            using (var g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.Black);
                IntPtr hdc = g.GetHdc();
                try
                {
                    int painted = 0;
                    for (int i = snap.Windows.Count - 1; i >= 0; i--)
                    {
                        var w = snap.Windows[i];
                        if (Native.IsIconic(w.Hwnd)) continue;
                        Native.SetViewportOrgEx(hdc, w.Rect.Left, w.Rect.Top, IntPtr.Zero);
                        if (Native.PrintWindow(w.Hwnd, hdc, 2)) painted++;
                    }
                    Native.SetViewportOrgEx(hdc, 0, 0, IntPtr.Zero);
                    Console.WriteLine("PANORAMA windows=" + painted);
                }
                finally
                {
                    g.ReleaseHdc(hdc);
                }
            }

            Rectangle crop = new Rectangle(0, 0, screenW, screenH);
            string region = Opt(o, "Region", "");
            if (region.Length > 0)
            {
                var parts = region.Split(',');
                double rx, ry, rw, rh;
                if (parts.Length == 4
                    && double.TryParse(parts[0], out rx) && double.TryParse(parts[1], out ry)
                    && double.TryParse(parts[2], out rw) && double.TryParse(parts[3], out rh))
                {
                    int x = (int)Math.Round(Math.Max(0, Math.Min(1, rx)) * screenW);
                    int y = (int)Math.Round(Math.Max(0, Math.Min(1, ry)) * screenH);
                    int cw = (int)Math.Round(Math.Max(0.01, rw) * screenW);
                    int ch = (int)Math.Round(Math.Max(0.01, rh) * screenH);
                    crop = new Rectangle(x, y,
                        Math.Max(1, Math.Min(screenW - x, cw)),
                        Math.Max(1, Math.Min(screenH - y, ch)));
                }
            }

            using (var cropped = bmp.Clone(crop, PixelFormat.Format24bppRgb))
            {
                ImageCodecInfo codec = null;
                foreach (var c in ImageCodecInfo.GetImageEncoders())
                    if (c.FormatID == ImageFormat.Jpeg.Guid) { codec = c; break; }
                if (codec == null) { cropped.Save(output, ImageFormat.Jpeg); }
                else
                {
                    using (var parameters = new EncoderParameters(1))
                    {
                        parameters.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 85L);
                        cropped.Save(output, codec, parameters);
                    }
                }
            }
            Console.WriteLine("OK " + output + " " + crop.Width + "x" + crop.Height
                + " screen=" + screenW + "x" + screenH);
        }
        return 0;
    }

    // ------------------------------------------------------------------- info

    static int Info(Dictionary<string, string> o)
    {
        Snap snap;
        try { snap = Load(o); } catch (Exception ex) { return Err(5, ex.Message); }
        Console.WriteLine("INFO windows=" + snap.Windows.Count + " foreground=" + snap.Foreground.ToInt64()
            + " focus=" + snap.Focus.ToInt64());
        foreach (var w in snap.Windows)
        {
            Console.WriteLine("WIN " + w.Hwnd.ToInt64() + " [" + w.Rect.Left + "," + w.Rect.Top + ","
                + w.Rect.Right + "," + w.Rect.Bottom + "] focus=" + w.Focus.ToInt64()
                + " " + w.ClassName + " | " + w.Title);
        }
        return 0;
    }
}
