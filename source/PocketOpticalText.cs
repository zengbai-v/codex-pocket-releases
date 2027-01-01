using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace PocketHud {
 // Align the visible glyph ink rather than the font line box. Measurement is cached
 // per font/text/DPI; actual HUD frames remain cached as before.
 internal static class OpticalText {
  internal struct Glyph {public Size Layout;public Rectangle Ink;}
  const TextFormatFlags BaseFlags=TextFormatFlags.NoPadding|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix|TextFormatFlags.Left|TextFormatFlags.Top;
  static readonly Dictionary<string,Glyph> cache=new Dictionary<string,Glyph>();
  internal static Glyph Measure(Graphics g,string text,Font font){
   if(String.IsNullOrEmpty(text))return new Glyph();
   string key=font.Name+"|"+font.SizeInPoints+"|"+(int)font.Style+"|"+font.GdiCharSet+"|"+font.GdiVerticalFont+"|"+g.DpiX+"|"+g.DpiY+"|"+text;
   Glyph item;if(cache.TryGetValue(key,out item))return item;
   Size measured=TextRenderer.MeasureText(g,text,font,new Size(4096,1024),BaseFlags);
   if(measured.Width<=0||measured.Height<=0||measured.Width>2048||measured.Height>256)return new Glyph{Layout=measured,Ink=Rectangle.Empty};
   const int pad=8;Size layout=new Size(measured.Width+4,measured.Height+4);
   using(var bmp=new Bitmap(layout.Width+pad*2,layout.Height+pad*2,PixelFormat.Format24bppRgb)){
    bmp.SetResolution(g.DpiX,g.DpiY);using(var mask=Graphics.FromImage(bmp)){mask.Clear(Color.White);TextRenderer.DrawText(mask,text,font,new Rectangle(pad,pad,layout.Width,layout.Height),Color.Black,Color.White,BaseFlags);}
    var region=new Rectangle(0,0,bmp.Width,bmp.Height);BitmapData data=bmp.LockBits(region,ImageLockMode.ReadOnly,PixelFormat.Format24bppRgb);
    try{int stride=Math.Abs(data.Stride);var row=new byte[stride];int minX=bmp.Width,minY=bmp.Height,maxX=-1,maxY=-1;
     for(int y=0;y<bmp.Height;y++){Marshal.Copy(IntPtr.Add(data.Scan0,y*data.Stride),row,0,stride);for(int x=0;x<bmp.Width;x++){int k=x*3;if(row[k]>=245&&row[k+1]>=245&&row[k+2]>=245)continue;minX=Math.Min(minX,x);minY=Math.Min(minY,y);maxX=Math.Max(maxX,x);maxY=Math.Max(maxY,y);}}
     item=new Glyph{Layout=layout,Ink=maxX<0?Rectangle.Empty:new Rectangle(minX-pad,minY-pad,maxX-minX+1,maxY-minY+1)};
    }finally{bmp.UnlockBits(data);}
   }
   if(cache.Count>=512)cache.Clear();cache[key]=item;return item;
  }
  internal static Rectangle Place(Glyph glyph,Rectangle bounds,bool center){
   if(glyph.Ink.IsEmpty||glyph.Ink.Width>bounds.Width-1||glyph.Ink.Height>bounds.Height-1)return Rectangle.Empty;
   int x=bounds.X+(center?(bounds.Width-glyph.Ink.Width)/2:0)-glyph.Ink.X,y=bounds.Y+(bounds.Height-glyph.Ink.Height)/2-glyph.Ink.Y;
   return new Rectangle(x,y,glyph.Layout.Width,glyph.Layout.Height);
  }
  public static void Draw(Graphics g,string text,Font font,Rectangle bounds,Color fore,bool center=true){
   if(bounds.Width<=0||bounds.Height<=0||String.IsNullOrEmpty(text))return;
   var glyph=Measure(g,text,font);var box=Place(glyph,bounds,center);
   if(box.IsEmpty){TextRenderer.DrawText(g,text,font,bounds,fore,TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.NoPadding|TextFormatFlags.NoPrefix|TextFormatFlags.EndEllipsis|(center?TextFormatFlags.HorizontalCenter:TextFormatFlags.Left));return;}
   var state=g.Save();try{g.SetClip(bounds,System.Drawing.Drawing2D.CombineMode.Intersect);TextRenderer.DrawText(g,text,font,box,fore,BaseFlags|TextFormatFlags.PreserveGraphicsClipping);}finally{g.Restore(state);}
  }
 }
}
