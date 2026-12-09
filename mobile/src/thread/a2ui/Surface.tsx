import { startTransition, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import type { A2uiAction } from "../../../../app/shared/a2ui";
import { A2UI_WORDS } from "../../../../app/shared/words";
import { binding, eventOf, httpsHref, ids, options, records, scalar, string, type Fields } from "../../../../app/shared/a2ui/surface";
import { table } from "../../../../app/shared/a2ui/table";
import { percent, skeletonRows, sparkData } from "../../../../app/shared/a2ui/chart";
import { useSurface, type WidgetView } from "../../../../app/shared/a2ui/use-surface";
import { MarkdownLink } from "../Markdown";
import { Chart } from "../../Chart";
import { Skeleton } from "../../Loader";
import { DialogButton } from "../../Button";
import { Badge, Card, Choice, EmptyState, Grid, Heading, Input, Kbd, KeyValueList, Progress, Segmented, Select, Stat, Switch, Table, Timeline } from "../../kit";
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

/**
 * A widget's text field keeps its own text while it is typed in: handed the widget's value on every key, the native field
 * could get back an older one as the widget redraws (a dropped key, a jumping caret). The widget's data follows as a
 * transition; a blur hands it over at once, before a button reads it. Not typed in, a new value (a reset, the agent's
 * update) starts the field over.
 */
function WidgetText({ value, onChange, ...props }: ComponentProps<typeof Input> & { value: string }) {
  const typed = useRef(value);
  const [typing, setTyping] = useState(false);
  const [field, setField] = useState({ value, key: 0 });
  if (!typing && value !== field.value && value !== typed.current) {
    typed.current = value;
    setField({ value, key: field.key + 1 });
  }
  return (
    <Input key={field.key} {...props} defaultValue={field.value}
      onChange={next => { typed.current = next; startTransition(() => onChange(next)); }}
      onFocus={event => { setTyping(true); props.onFocus?.(event); }}
      onBlur={event => { setTyping(false); onChange(typed.current); props.onBlur?.(event); }} />
  );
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
        <WidgetText label={label} value={words("value")} placeholder={words("placeholder")} editable={!locked} multiline={node.component === "TextArea"} onChange={change} />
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
    case "Link": {
      const href = httpsHref(value("href"));
      const label = words("text");
      return href ? <MarkdownLink url={href}>{label || href}</MarkdownLink> : <Text style={styles.body}>{label}</Text>;
    }
    case "Table": return <Table title={words("title")} searchable={value("searchable") === true} {...table(value("columns"), value("rows"))} />;
    case "Badge": {
      const tone = words("tone");
      return <Badge label={words("text")} tone={tone === "success" || tone === "warning" || tone === "destructive" ? tone : undefined} />;
    }
    case "Kbd": return <Kbd label={words("text")} />;
    case "Progress": return <Progress label={label || "Progress"} value={percent(value("value"))} />;
    case "Timeline": return <Timeline events={records(value("items")).map(event => ({
      title: string(event.title), time: string(event.time), detail: string(event.description), current: event.status === "current",
    }))} />;
    case "Skeleton": return <Skeleton rows={skeletonRows(value("rows"))} words={label || "Loading"} />;
    case "EmptyState": return <EmptyState title={words("title")} detail={words("description")} />;
    case "Stat": return <Stat label={label} value={scalar(value("value"))} delta={words("delta")} />;
    case "KeyValueList": return <KeyValueList title={words("title")} items={records(value("items")).map(item => ({ label: string(item.label), value: scalar(item.value) }))} />;
    case "LineChart":
    case "BarChart": return <Chart title={words("title")} subtitle={words("subtitle")} data={value("data")} kind={node.component === "LineChart" ? "line" : "bar"} />;
    case "Sparkline": return <Chart title={label} subtitle={scalar(value("value"))} data={sparkData(value("values"))} kind="sparkline" />;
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
