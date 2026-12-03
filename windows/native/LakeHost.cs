// The same local 4K film powers Windows' .scr contract and the desktop layer.
// Build with the Windows .NET Framework compiler (see build-native.cjs).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Forms = System.Windows.Forms;

internal static class LakeHost {
    const int Child=0x40000000, Popup=unchecked((int)0x80000000), ToolWindow=0x80, NoActivate=0x08000000;
    const int Layered=0x80000, Raised=0x00200000, NoMove=2, NoSize=1, NoZOrder=4, DoNotActivate=0x10, Show=0x40;
    [StructLayout(LayoutKind.Sequential)] struct Point { public int X,Y; }
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left,Top,Right,Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Input { public uint Size,Time; }
    delegate bool EnumWindow(IntPtr hwnd,IntPtr param);
    [DllImport("user32",CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls,string title);
    [DllImport("user32",CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent,IntPtr after,string cls,string title);
    [DllImport("user32")] static extern bool EnumWindows(EnumWindow fn,IntPtr param);
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
    [DllImport("user32")] static extern IntPtr GetParent(IntPtr hwnd);
    [DllImport("user32",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,System.Text.StringBuilder text,int size);
    [DllImport("user32")] static extern int GetWindowLong(IntPtr hwnd,int index);
    [DllImport("user32")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32")] static extern bool GetClientRect(IntPtr hwnd,out Rect rect);
    [DllImport("user32")] static extern int MapWindowPoints(IntPtr from,IntPtr to,ref Point point,uint count);
    [DllImport("user32")] static extern bool GetLastInputInfo(ref Input info);
    [DllImport("user32")] static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int w,int h,int flags);
    [DllImport("user32")] static extern bool SetLayeredWindowAttributes(IntPtr hwnd,uint color,byte alpha,int flags);
    [DllImport("user32")] static extern IntPtr SendMessageTimeout(IntPtr hwnd,uint msg,IntPtr w,IntPtr l,uint flags,uint timeout,out IntPtr result);

    static readonly string folder=AppDomain.CurrentDomain.BaseDirectory;
    static readonly List<Surface> surfaces=new List<Surface>();
    static readonly IntPtr zero=IntPtr.Zero;
    static IntPtr host,below;
    static bool wallpaper,preview,announced,displayChanged;
    static Process owner;
    static uint inputAtStart;
    static DispatcherTimer timer;
    static int exitCode;
    static string report;
    static readonly string trace=Environment.GetEnvironmentVariable("WANGYUAN_DESKTOP_TRACE");
    static void Trace(string text) {
        if(!String.IsNullOrEmpty(trace))try{File.AppendAllText(trace,DateTime.UtcNow.ToString("HH:mm:ss.fff")+" "+text+Environment.NewLine);}catch(IOException){}
    }
    static void Notify(string text) {
        Trace(text);
        if(report!=null){try{File.WriteAllText(report,text);}catch(IOException){}}
    }
    static void Exit(int code) {
        exitCode=code;
        Dispatcher.CurrentDispatcher.BeginInvokeShutdown(DispatcherPriority.Background);
    }
    // Only create our own child HWNDs. The desktop icons and the system wallpaper
    // stay in their own windows. Explorer can recreate its wallpaper host at runtime.
    static bool DesktopParent() {
        IntPtr shell=FindWindow("Progman",null),unused;
        if(shell==zero)return false;
        SendMessageTimeout(shell,0x052c,new IntPtr(13),IntPtr.Zero,2,800,out unused);
        SendMessageTimeout(shell,0x052c,new IntPtr(13),new IntPtr(1),2,800,out unused);
        IntPtr icons=FindWindowEx(shell,zero,"SHELLDLL_DefView",null);
        if((GetWindowLong(shell,-20)&Raised)!=0 && icons!=zero) {
            host=shell;below=icons;return true;
        }
        uint shellPid;GetWindowThreadProcessId(shell,out shellPid);
        IntPtr worker=zero;
        EnumWindows(delegate(IntPtr hwnd,IntPtr p) {
            uint pid;GetWindowThreadProcessId(hwnd,out pid);
            if(pid!=shellPid || FindWindowEx(hwnd,zero,"SHELLDLL_DefView",null)==zero)return true;
            var cls=new System.Text.StringBuilder(80);GetClassName(hwnd,cls,80);
            if(hwnd!=shell && cls.ToString()!="WorkerW")return true;
            IntPtr candidate=hwnd;
            while((candidate=FindWindowEx(zero,candidate,"WorkerW",null))!=zero){
                GetWindowThreadProcessId(candidate,out pid);
                if(pid==shellPid && FindWindowEx(candidate,zero,"SHELLDLL_DefView",null)==zero){worker=candidate;break;}
            }
            return worker==zero;
        },zero);
        if(worker==zero)return false;
        host=worker;below=zero;return true;
    }
    sealed class Surface : IDisposable {
        internal HwndSource Window;
        internal MediaPlayer Film;
        internal bool Ready;
        readonly Grid root=new Grid { Background=Brushes.Black,ClipToBounds=true,IsHitTestVisible=false };
        internal Surface(int x,int y,int w,int h) {
            var p=new HwndSourceParameters("Wangyuan Lake") {
                ParentWindow=host,WindowStyle=host==zero?Popup:Child,
                ExtendedWindowStyle=ToolWindow|NoActivate|(below!=zero?Layered:0),
                PositionX=x,PositionY=y,Width=w,Height=h,WindowClassStyle=0
            };
            Window=new HwndSource(p);
            if(wallpaper)Window.AddHook(delegate(IntPtr hwnd,int message,IntPtr wp,IntPtr lp,ref bool handled) {
                if(message==0x84){handled=true;return new IntPtr(-1);} // HTTRANSPARENT
                return IntPtr.Zero;
            });
            var still=new BitmapImage();
            still.BeginInit();still.CacheOption=BitmapCacheOption.OnLoad;
            still.UriSource=new Uri(Path.Combine(folder,"lake.jpg"));still.EndInit();still.Freeze();
            root.Children.Add(new Image { Source=still,Stretch=Stretch.UniformToFill });
            Film=new MediaPlayer { IsMuted=true,Volume=0 };
            var drawing=new VideoDrawing { Player=Film,Rect=new System.Windows.Rect(0,0,3840,2160) };
            root.Children.Add(new Image { Source=new DrawingImage(drawing),Stretch=Stretch.UniformToFill });
            Film.MediaOpened+=delegate {
                Ready=Film.NaturalVideoWidth>0;
                Trace("opened "+Film.NaturalVideoWidth+"x"+Film.NaturalVideoHeight);
            };
            Film.MediaEnded+=delegate { Film.Position=TimeSpan.Zero;Film.Play(); };
            Film.MediaFailed+=delegate(object sender,ExceptionEventArgs e) {
                Notify("error: "+e.ErrorException.Message);Exit(3);
            };
            Window.RootVisual=root;
            if(below!=zero)SetLayeredWindowAttributes(Window.Handle,0,255,2);
            IntPtr order=host==zero?new IntPtr(-1):below;
            if(!SetWindowPos(Window.Handle,order,x,y,w,h,DoNotActivate|Show))throw new InvalidOperationException("Cannot position landscape");
            if(host!=zero && GetParent(Window.Handle)!=host)throw new InvalidOperationException("桌面宿主未能挂接");
            Trace("mounted "+Window.Handle+" under "+host+" after "+order+" at "+x+","+y+" "+w+"x"+h);
            Film.Open(new Uri(Path.Combine(folder,"lake.mp4")));Film.Play();
        }
        public void Dispose() {
            Film.Stop();Film.Close();Window.Dispose();
        }
    }
    static void Clear() {
        foreach(var s in surfaces)s.Dispose();
        surfaces.Clear();
    }
    static void Rebuild() {
        Clear();
        if(wallpaper&&!DesktopParent())throw new InvalidOperationException("找不到 Windows 桌面图标层");
        if(preview){
            Rect rect;if(!GetClientRect(host,out rect))throw new InvalidOperationException("屏保预览窗口已关闭");
            surfaces.Add(new Surface(0,0,Math.Max(1,rect.Right),Math.Max(1,rect.Bottom)));return;
        }
        foreach(var screen in Forms.Screen.AllScreens){
            var r=screen.Bounds;var at=new Point { X=r.X,Y=r.Y };
            if(host!=zero)MapWindowPoints(zero,host,ref at,1);
            surfaces.Add(new Surface(at.X,at.Y,r.Width,r.Height));
        }
    }
    static uint LastInput() {
        var i=new Input { Size=(uint)Marshal.SizeOf(typeof(Input)) };
        return GetLastInputInfo(ref i)?i.Time:0;
    }
    static string layout;
    static string MonitorLayout() {
        return String.Join(";",Array.ConvertAll(Forms.Screen.AllScreens,s=>s.DeviceName+" "+s.Bounds));
    }
    static int ticks;
    static void Tick(object sender,EventArgs e) {
        try {
            if(owner!=null && owner.HasExited || preview&&!IsWindow(host) || !wallpaper&&!preview&&LastInput()!=inputAtStart){ Exit(0);return; }
            bool changed=displayChanged;displayChanged=false;
            string current=changed?MonitorLayout():layout;
            bool lost=wallpaper && (!IsWindow(host)||surfaces.Exists(s=>!IsWindow(s.Window.Handle)));
            // Media/DWM can broadcast settings notifications as windows appear.
            // Only a genuine topology change or destroyed desktop host needs a rebuild.
            if(lost || (!preview && current!=layout)){
                Trace("rebind lost="+lost+" valid parent="+IsWindow(host)+" changed="+changed+" layout="+current);
                layout=current;Rebuild();
            }
            if(preview && surfaces.Count==1){
                Rect r;if(GetClientRect(host,out r))SetWindowPos(surfaces[0].Window.Handle,zero,0,0,r.Right,r.Bottom,NoMove|NoZOrder|DoNotActivate);
            }
            if(!String.IsNullOrEmpty(trace) && ticks++%10==0 && surfaces.Count>0)Trace("clock "+surfaces[0].Ready+" time "+surfaces[0].Film.Position.TotalSeconds);
            if(!announced&&surfaces.TrueForAll(s=>s.Ready&&s.Film.Position.TotalMilliseconds>0)){
                announced=true;Notify("playing");
            }
        } catch(Exception ex){ Notify("error: "+ex.Message);Exit(2); }
    }
    [STAThread] static int Main(string[] args) {
        try {
            string command=args.Length>0?args[0].ToLowerInvariant():"/c";
            if(command.StartsWith("/c")||command.StartsWith("-c")){
                MessageBox.Show("晨雾山湖 · 4K 无声动态屏保。等待时间可在 Windows 屏幕保护程序设置中调整。","望远山湖");return 0;
            }
            wallpaper=command=="/wallpaper";preview=command.StartsWith("/p")||command.StartsWith("-p");
            if(wallpaper){
                if(args.Length<3)return 2;
                owner=Process.GetProcessById(int.Parse(args[1]));report=args[2];
            }else if(preview){
                string handle=command.Contains(":")?command.Substring(command.IndexOf(':')+1):args[1];
                host=new IntPtr(long.Parse(handle));
                if(host==zero || !IsWindow(host))return 2;
                if(args.Length>2)report=args[2]; // Used by the isolated preview check.
            }else if(command!="/s"&&command!="-s")return 2;
            Trace("starting "+command);layout=MonitorLayout();Rebuild();Trace("native view ready");inputAtStart=LastInput();
            var dispatcher=Dispatcher.CurrentDispatcher;
            Microsoft.Win32.SystemEvents.DisplaySettingsChanged+=delegate { dispatcher.BeginInvoke(new Action(()=>displayChanged=true)); };
            if(wallpaper){
                Microsoft.Win32.SystemEvents.SessionSwitch+=delegate(object sender,Microsoft.Win32.SessionSwitchEventArgs e) {
                    bool locked=e.Reason==Microsoft.Win32.SessionSwitchReason.SessionLock;
                    if(locked || e.Reason==Microsoft.Win32.SessionSwitchReason.SessionUnlock)
                        dispatcher.BeginInvoke(new Action(()=>{foreach(var surface in surfaces){if(locked)surface.Film.Pause();else surface.Film.Play();}}));
                };
            }
            timer=new DispatcherTimer { Interval=TimeSpan.FromMilliseconds(preview||!wallpaper?160:450) };
            timer.Tick+=Tick;timer.Start();
            // WPF handles video on a media clock even when a covering window prevents repaint.
            Trace("dispatch");Dispatcher.Run();
            timer.Stop();Clear();return exitCode;
        }catch(Exception ex){Notify("error: "+ex.Message);return 2;}
    }
}
