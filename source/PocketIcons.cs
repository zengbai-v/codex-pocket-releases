using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace PocketHud
{
    /// <summary>Original Pocket identity: the folded P, three optical variants.</summary>
    public static class PocketIcons
    {
        enum Kind { Tray, Caption, Taskbar }

        static readonly Lazy<Icon> tray = new Lazy<Icon>(() => MakeIcon(Kind.Tray, SystemInformation.SmallIconSize.Width));
        static readonly Lazy<Icon> caption = new Lazy<Icon>(() => MakeIcon(Kind.Caption, SystemInformation.SmallIconSize.Width));
        static readonly Lazy<Icon> taskbar = new Lazy<Icon>(() => MakeIcon(Kind.Taskbar, SystemInformation.IconSize.Width));

        public static Icon Tray { get { return tray.Value; } }
        public static Icon Caption { get { return caption.Value; } }
        public static Icon Taskbar { get { return taskbar.Value; } }

        [DllImport("user32.dll", SetLastError=true)]
        static extern bool DestroyIcon(IntPtr hIcon);
        [DllImport("user32.dll", CharSet=CharSet.Auto)]
        static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        public static void Apply(Form form)
        {
            if (form == null) throw new ArgumentNullException("form");
            form.Icon = Caption;
            form.HandleCreated -= OnFormHandleCreated;
            form.HandleCreated += OnFormHandleCreated;
            if (form.IsHandleCreated) ApplyAfterInitialization(form);
        }
        static void OnFormHandleCreated(object sender, EventArgs args)
        {
            ApplyAfterInitialization((Form)sender);
        }
        static void ApplyAfterInitialization(Form form)
        {
            ApplyNative(form);
            // WinForms assigns its own small/big copies after HandleCreated.
            // One queued pass restores our deliberately distinct optical versions.
            if (!form.IsDisposed && form.IsHandleCreated)
                form.BeginInvoke((MethodInvoker)(() => ApplyNative(form)));
        }
        static void ApplyNative(Form form)
        {
            if (form.IsDisposed || !form.IsHandleCreated) return;
            const int WM_SETICON = 0x0080;
            SendMessage(form.Handle, WM_SETICON, IntPtr.Zero, Caption.Handle);
            SendMessage(form.Handle, WM_SETICON, new IntPtr(1), Taskbar.Handle);
        }

        static Icon MakeIcon(Kind kind, int size)
        {
            using (Bitmap b = Render(kind, Math.Max(16, size)))
            {
                IntPtr handle = b.GetHicon();
                try { return (Icon)Icon.FromHandle(handle).Clone(); }
                finally { DestroyIcon(handle); }
            }
        }

        static GraphicsPath Rounded(RectangleF box, float radius)
        {
            GraphicsPath p = new GraphicsPath();
            float d = radius * 2;
            p.AddArc(box.Left, box.Top, d, d, 180, 90);
            p.AddArc(box.Right - d, box.Top, d, d, 270, 90);
            p.AddArc(box.Right-d, box.Bottom-d, d, d, 0, 90);
            p.AddArc(box.Left, box.Bottom-d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        // A single continuous, custom P curve. Its terminal remains open at bottom.
        // Keep the mark geometric rather than borrowing a font or brand glyph.
        static GraphicsPath Mark()
        {
            GraphicsPath p = new GraphicsPath();
            p.StartFigure();
            p.AddLine(22f, 46f, 22f, 18f);
            p.AddLine(22f, 18f, 35f, 18f);
            p.AddBezier(35f,18f,42.8f,18f,46.5f,22f,46.5f,29.4f);
            p.AddBezier(46.5f,29.4f,46.5f,36.4f,42f,40f,35f,40f);
            p.AddLine(35f,40f,22f,40f);
            return p;
        }

        static void Quality(Graphics g)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.CompositingQuality = CompositingQuality.HighQuality;
        }

        static Bitmap Render(Kind kind, int px)
        {
            const int oversample = 4;
            int canvas = px * oversample;
            using (Bitmap hi = new Bitmap(canvas, canvas, PixelFormat.Format32bppArgb))
            using (Graphics g = Graphics.FromImage(hi))
            {
                g.Clear(Color.Transparent); Quality(g);
                g.ScaleTransform(canvas / 64f, canvas / 64f);
                Color mint = Color.FromArgb(99,222,179);
                Color paleMint = Color.FromArgb(167,247,216);
                Color deep = Color.FromArgb(18,23,27);
                bool large = px >= 40;
                if (kind == Kind.Tray)
                {
                    // The tray gets a filled silhouette: visible in both light and dark shells.
                    using (GraphicsPath tile = Rounded(new RectangleF(5.5f,5.5f,53f,53f),14f))
                    using (SolidBrush fill = new SolidBrush(mint))
                    using (Pen edge = new Pen(Color.FromArgb(11,54,46),2.5f))
                    {
                        g.FillPath(fill,tile);
                        g.DrawPath(edge,tile);
                    }
                    using (GraphicsPath mark = Mark())
                    using (Pen pen = new Pen(Color.FromArgb(15,54,43),7.5f))
                    {
                        pen.StartCap = LineCap.Round;
                        pen.EndCap = LineCap.Round;
                        pen.LineJoin = LineJoin.Round;
                        g.DrawPath(pen,mark);
                    }
                    using (SolidBrush dot = new SolidBrush(Color.FromArgb(15,54,43)))
                        g.FillEllipse(dot,42.5f,45f,7.8f,7.8f);
                }
                else
                {
                    float inset = kind == Kind.Caption ? 5.2f : 4.5f;
                    RectangleF box = new RectangleF(inset,inset,64f-2*inset,64f-2*inset);
                    float r = kind == Kind.Caption ? 12.7f : 14.5f;
                    if (kind == Kind.Taskbar && large)
                    {
                        using (GraphicsPath sh = Rounded(new RectangleF(4.8f,6.4f,55f,55f),15f))
                        using (SolidBrush shadow = new SolidBrush(Color.FromArgb(135,0,0,0)))
                            g.FillPath(shadow,sh);
                    }
                    using (GraphicsPath tile = Rounded(box,r))
                    using (LinearGradientBrush fill = new LinearGradientBrush(box, Color.FromArgb(43,53,60), Color.FromArgb(13,19,23), LinearGradientMode.ForwardDiagonal))
                    using (Pen rim = new Pen(Color.FromArgb(93,111,119), kind == Kind.Caption ? 2.7f : 2.1f))
                    {
                        g.FillPath(fill,tile);
                        g.DrawPath(rim,tile);
                    }
                    if (kind == Kind.Taskbar && large)
                    {
                        // Fine inner bevel is deliberately omitted at tray/caption sizes.
                        using (GraphicsPath inner = Rounded(new RectangleF(8f,8f,48f,48f),11.1f))
                        using (Pen light = new Pen(Color.FromArgb(68,174,203,201),0.9f))
                            g.DrawPath(light,inner);
                        using (GraphicsPath scan = new GraphicsPath())
                        using (Pen highlight = new Pen(Color.FromArgb(135,179,221,215),1.2f))
                        {
                            scan.AddBezier(17f,10.7f,22f,9f,36f,9f,43f,10.3f);
                            highlight.StartCap=LineCap.Round;
                            highlight.EndCap=LineCap.Round;
                            g.DrawPath(highlight,scan);
                        }
                    }
                    using (GraphicsPath mark = Mark())
                    using (LinearGradientBrush markGradient = new LinearGradientBrush(new RectangleF(19f,15f,33f,34f),paleMint,mint,LinearGradientMode.ForwardDiagonal))
                    using (Pen pen = kind == Kind.Taskbar && large
                        ? new Pen(markGradient,7f)
                        : new Pen(mint, kind == Kind.Caption ? 7.3f : 7.5f))
                    {
                        pen.StartCap=LineCap.Round;
                        pen.EndCap=LineCap.Round;
                        pen.LineJoin=LineJoin.Round;
                        g.DrawPath(pen,mark);
                    }
                    using (SolidBrush dot = new SolidBrush(kind == Kind.Taskbar ? paleMint : mint))
                        g.FillEllipse(dot,42.5f,45f,8f,8f);
                    if (kind == Kind.Taskbar && large)
                    {
                        // The smaller inset keeps the dot readable even in a tiny badge.
                        using (SolidBrush gleam = new SolidBrush(Color.FromArgb(165,255,255,255)))
                            g.FillEllipse(gleam,44.1f,46.4f,2.2f,2.2f);
                    }
                }
                Bitmap result = new Bitmap(px, px, PixelFormat.Format32bppArgb);
                using (Graphics final = Graphics.FromImage(result))
                using (ImageAttributes ia = new ImageAttributes())
                {
                    final.Clear(Color.Transparent);
                    Quality(final);
                    final.CompositingMode = CompositingMode.SourceCopy;
                    ia.SetWrapMode(WrapMode.TileFlipXY);
                    final.DrawImage(hi,new Rectangle(0,0,px,px),0,0,canvas,canvas,GraphicsUnit.Pixel,ia);
                }
                return result;
            }
        }

        // Native Windows ICO container; PNG frames make every resolution retain true alpha.
        static void WriteIco(string filename, Kind kind)
        {
            int[] sizes = {16,20,24,32,40,48,64,128,256};
            List<byte[]> frames = new List<byte[]>();
            foreach (int size in sizes)
            {
                using (Bitmap b = Render(kind,size))
                using (MemoryStream png = new MemoryStream())
                {
                    b.Save(png,ImageFormat.Png);
                    frames.Add(png.ToArray());
                }
            }
            using (BinaryWriter writer = new BinaryWriter(File.Create(filename)))
            {
                writer.Write((ushort)0);
                writer.Write((ushort)1);
                writer.Write((ushort)sizes.Length);
                int offset = 6 + 16*sizes.Length;
                for (int i=0;i<sizes.Length;i++)
                {
                    byte dimension = (byte)(sizes[i]==256 ? 0 : sizes[i]);
                    writer.Write(dimension); writer.Write(dimension);
                    writer.Write((byte)0); writer.Write((byte)0);
                    writer.Write((ushort)1); writer.Write((ushort)32);
                    writer.Write(frames[i].Length); writer.Write(offset);
                    offset += frames[i].Length;
                }
                foreach (byte[] frame in frames) writer.Write(frame);
            }
        }

        // Build-only export for shortcuts, installer assets, and non-GUI review.
        public static void Export(string directory)
        {
            Directory.CreateDirectory(directory);
            WriteIco(Path.Combine(directory,"status-tray.ico"),Kind.Tray);
            WriteIco(Path.Combine(directory,"status-caption.ico"),Kind.Caption);
            WriteIco(Path.Combine(directory,"status-taskbar.ico"),Kind.Taskbar);
            Preview(Path.Combine(directory,"icon-preview.png"));
        }

        static void Preview(string filename)
        {
            // Optical check, both Windows backgrounds, small true-size marks.
            using (Bitmap board = new Bitmap(720,346,PixelFormat.Format32bppArgb))
            using (Graphics g = Graphics.FromImage(board))
            using (Font title = new Font("Segoe UI",12,FontStyle.Bold))
            using (Font text = new Font("Segoe UI",10,FontStyle.Regular))
            using (SolidBrush ink = new SolidBrush(Color.FromArgb(225,239,237)))
            using (SolidBrush quiet = new SolidBrush(Color.FromArgb(135,157,163)))
            {
                g.Clear(Color.FromArgb(14,18,20));
                Quality(g);
                string[] captions = {"TRAY  /  16px","WINDOW  /  20px","TASKBAR  /  48px"};
                Kind[] kinds = {Kind.Tray,Kind.Caption,Kind.Taskbar};
                int[] sizes = {16,20,48};
                for (int i=0;i<3;i++)
                {
                    int x=20+i*235;
                    g.DrawString(captions[i],title,ink,x,12);
                    using (GraphicsPath dark = Rounded(new RectangleF(x,44,210,113),12))
                    using (SolidBrush b = new SolidBrush(Color.FromArgb(34,38,43)))
                        g.FillPath(b,dark);
                    using (GraphicsPath light = Rounded(new RectangleF(x,168,210,113),12))
                    using (SolidBrush b = new SolidBrush(Color.FromArgb(244,248,249)))
                        g.FillPath(b,light);
                    using (Bitmap large = Render(kinds[i],84))
                    {
                        g.DrawImageUnscaled(large,x+20,59);
                        g.DrawImageUnscaled(large,x+20,183);
                    }
                    using (Bitmap native = Render(kinds[i],sizes[i]))
                    {
                        g.DrawImageUnscaled(native,x+151-sizes[i]/2,100-sizes[i]/2);
                        g.DrawImageUnscaled(native,x+151-sizes[i]/2,224-sizes[i]/2);
                    }
                    g.DrawString("84px / native",text,quiet,x+20,301);
                }
                board.Save(filename,ImageFormat.Png);
            }
        }
    }
}
