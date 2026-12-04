package sh.brigadier.demo;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import android.widget.*;

/** DemoShop: a name, Continue, Gift wrap, Pay now, and an error in the log. */
public class Main extends Activity {
  String name = "";

  @Override protected void onCreate(Bundle b) { super.onCreate(b); first(); }

  LinearLayout page(String title) {
    LinearLayout l = new LinearLayout(this);
    l.setOrientation(LinearLayout.VERTICAL);
    l.setPadding(48, 160, 48, 48);
    TextView t = new TextView(this); t.setText(title); t.setTextSize(28); l.addView(t);
    setContentView(l);
    return l;
  }

  void first() {
    LinearLayout l = page("Checkout");
    EditText field = new EditText(this); field.setHint("Name"); field.setSingleLine(); l.addView(field);
    Button go = new Button(this); go.setText("Continue"); l.addView(go);
    go.setOnClickListener(v -> { name = field.getText().toString(); second(); });
  }

  void second() {
    LinearLayout l = page("Order for " + name);
    CheckBox wrap = new CheckBox(this); wrap.setText("Gift wrap"); l.addView(wrap);
    Button pay = new Button(this); pay.setText("Pay now"); l.addView(pay);
    TextView out = new TextView(this); l.addView(out);
    pay.setOnClickListener(v -> {
      Log.e("DemoShop", "Payment failed: card declined for " + name + (wrap.isChecked() ? " (gift wrap)" : ""));
      out.setText("Something went wrong");
    });
  }
}
