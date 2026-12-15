package tech.panghuli.googlefimonitor.iconprobe;

import android.app.Activity;
import android.app.Instrumentation;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.os.Bundle;

public class IconProbe extends Instrumentation {
  public void onCreate(Bundle arguments) { super.onCreate(arguments); start(); }

  public void onStart() {
    Bundle result = new Bundle();
    Drawable icon = getTargetContext().getApplicationInfo().loadIcon(getTargetContext().getPackageManager());
    int size = 432;
    Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
    icon.setBounds(0, 0, size, size);
    icon.draw(new Canvas(bitmap));
    int first = size, last = -1;
    for (int x = 0; x < size; x++) {
      int pixel = bitmap.getPixel(x, size / 2);
      if (((pixel >> 16) & 255) > 240 && ((pixel >> 8) & 255) > 240 && (pixel & 255) > 240) {
        first = Math.min(first, x);
        last = x;
      }
    }
    double ratio = (last - first + 1) / (double) size;
    result.putString("drawable", icon.getClass().getSimpleName());
    result.putString("whiteDiameterRatio", String.valueOf(ratio));
    finish(ratio > 0.67 && ratio < 0.71 ? Activity.RESULT_OK : Activity.RESULT_CANCELED, result);
  }
}
