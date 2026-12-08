import { useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import type { A2uiAction } from "../../../../app/shared/a2ui";
import { A2UI_WORDS } from "../../../../app/shared/words";
import { binding, eventOf, ids, options, records, string, table, type Fields } from "../../../../app/shared/a2ui/surface";
import { useSurface, type WidgetView } from "../../../../app/shared/a2ui/use-surface";
import { DialogButton } from "../../Button";
import { Card, Choice, Grid, Heading, Input, Segmented, Select, Switch, Table } from "../../kit";
import { color, space, text } from "../../theme";
import { Opening, Words } from "../rows/parts";

export function A2uiSurface({ surfaceId, messages, draftKey, fallback, pending, onAction }: {
  surfaceId: string;
  messages: readonly unknown[];
  draftKey: string;
  fallback?: string;
  pending: boolean;
  onAction?: (action: A2uiAction) => void;
}) {
  const view = useSurface({ surfaceId, messages, draftKey, pending, onAction });
  return view ? <Widget id="root" scope={draftKey} view={view} /> : (
    <Text accessibilityLiveRegion="polite" style={styles.quiet}>{fallback || A2UI_WORDS.waiting}</Text>
  );
}

function Tabs({ tabs, label, render }: { tabs: Fields[]; label: string; render: (id: unknown) => ReactNode }) {
  const [selected, setSelected] = useState("0");
  const active = tabs[Number(selected)] ?? tabs[0];
  return active ? (
    <View style={styles.stack}>
      <Segmented label={label} value={tabs[Number(selected)] ? selected : "0"} options={tabs.map((tab, index) => ({ value: String(index), label: string(tab.title) }))} onChange={setSelected} />
      {render(active.child)}
    </View>
  ) : null;
}

function Widget({ id, scope, view }: { id: string; scope: string; view: WidgetView }) {
  const node = view.nodes.get(id);
  if (!node) return null;
  const value = (name: string) => view.value(node[name]);
  const words = (name: string) => string(value(name));
  const render = (child: unknown) => typeof child === "string" ? <Widget key={child} id={child} scope={scope} view={view} /> : null;
  const children = () => ids(value("children")).map(render);
  const label = words("label");
  const disabled = view.disabled || value("disabled") === true;
  const locked = disabled || !binding(node.value)?.length;
  const change = (next: unknown) => view.change(node.value, next);

  switch (node.component) {
    case "Column": return <View style={styles.stack}>{children()}</View>;
    case "Row": return <View style={styles.row}>{children()}</View>;
    case "Grid": return <Grid>{children()}</Grid>;
    case "Card": return <Card><View style={styles.card}>{words("title") ? <Heading title={words("title")} /> : null}{children()}</View></Card>;
    case "Section": return <View style={styles.stack}><Heading title={words("title")} />{children()}</View>;
    case "Title": return <Heading title={words("text")} />;
    case "Text": {
      const variant = words("variant");
      if (variant === "h1" || variant === "h2" || variant === "h3") return <Heading title={words("text")} />;
      return <Text selectable style={variant === "caption" ? styles.quiet : styles.body}>{words("text")}</Text>;
    }
    case "Divider": return <View style={styles.divider} />;
    case "Button": return (
      <View style={styles.button}>
        <DialogButton title={label} variant={words("variant") === "secondary" ? "secondary" : "default"}
          disabled={disabled || !string(eventOf(node).name)} onPress={() => view.submit(node)} />
      </View>
    );
    case "CheckBox": return <Choice label={label} checked={value("value") === true} disabled={locked} onPress={() => change(value("value") !== true)} />;
    case "Switch": return <View style={styles.row}><Switch label={label} on={value("value") === true} disabled={locked} onChange={change} /><Text style={styles.body}>{label}</Text></View>;
    case "TextField":
    case "TextArea": return (
      <View style={styles.field}>
        <Text style={styles.body}>{label}</Text>
        <Input label={label} value={words("value")} placeholder={words("placeholder")} editable={!locked} multiline={node.component === "TextArea"} onChange={change} />
      </View>
    );
    case "RadioGroup": return (
      <View accessibilityRole="radiogroup" accessibilityLabel={label}>
        {label ? <Text style={styles.body}>{label}</Text> : null}
        {options(value("options")).map(option => <Choice key={option.value} label={option.label} radio checked={option.value === words("value")} disabled={locked} onPress={() => change(option.value)} />)}
      </View>
    );
    case "Select": return <View style={styles.field}><Text style={styles.body}>{label}</Text><Select label={label} value={words("value")} options={options(value("options"))} disabled={locked} onChange={change} /></View>;
    case "SegmentedControl": return <Segmented label={label} value={words("value")} options={options(value("options"))} disabled={locked} onChange={change} />;
    case "Tabs": return <Tabs label={label || "Tabs"} tabs={records(value("tabs"))} render={render} />;
    case "Accordion": return (
      <View style={styles.stack}>
        {records(value("items")).map((item, index) => (
          <Opening key={index} keep={`${scope}:${id}:${index}`} label={string(item.title)} detail={
            <View style={styles.stack}>
              {typeof item.text === "string" ? <Text selectable style={styles.quiet}>{item.text}</Text> : null}
              {render(item.child)}
            </View>
          }>
            <Words verb={string(item.title)} />
          </Opening>
        ))}
      </View>
    );
    case "Table": return <Table title={words("title")} {...table(value("columns"), value("rows"))} />;
    default: return null;
  }
}

const styles = StyleSheet.create({
  stack: { gap: space(3) },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space(3) },
  card: { padding: space(4), gap: space(3) },
  field: { gap: space(1) },
  body: { ...text.sm, color: color.foreground, flexShrink: 1 },
  quiet: { ...text.xs, color: color.mutedForeground },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: color.divider },
  button: { alignSelf: "flex-start" },
});
