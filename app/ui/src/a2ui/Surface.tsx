import { useId, useState, type ReactNode } from "react";

import type { A2uiAction } from "../../../shared/a2ui";
import { A2UI_WORDS } from "../../../shared/words";
import { binding, eventOf, ids, options, records, string, table, type Fields } from "../../../shared/a2ui/surface";
import { useSurface, type WidgetView } from "../../../shared/a2ui/use-surface";
import { ChevronRightAlt } from "../icons";
import { Button } from "../components/button";
import { CheckboxRow } from "../components/checkbox-row";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../components/collapsible";
import { Grid } from "../components/grid";
import { Input } from "../components/input";
import { Radio, RadioGroup } from "../components/radio";
import { Section } from "../components/section";
import { Segmented } from "../components/segmented";
import { Select } from "../components/select";
import { SettingsCard } from "../components/settings-card";
import { Switch } from "../components/switch";
import { Table } from "../components/table";
import { Textarea } from "../components/textarea";

export function A2uiSurface({ surfaceId, messages, draftKey, fallback, pending, onAction }: {
  surfaceId: string;
  messages: readonly unknown[];
  draftKey: string;
  fallback?: string;
  pending: boolean;
  onAction?: (action: A2uiAction) => void;
}) {
  const view = useSurface({ surfaceId, messages, draftKey, pending, onAction });
  return view ? <div role="group" aria-label="Interactive reply" className="min-w-0"><Widget id="root" view={view} /></div>
    : <p role="status" className="text-sm text-muted-foreground">{fallback || A2UI_WORDS.waiting}</p>;
}

function Tabs({ tabs, label, render }: { tabs: Fields[]; label: string; render: (id: unknown) => ReactNode }) {
  const [selected, setSelected] = useState("0");
  const choices = tabs.map((tab, index) => ({ value: String(index), label: string(tab.title) }));
  const active = tabs[Number(selected)] ?? tabs[0];
  return active ? (
    <div className="flex min-w-0 flex-col gap-2">
      <Segmented label={label} value={tabs[Number(selected)] ? selected : "0"} options={choices} onChange={setSelected} fill />
      {render(active.child)}
    </div>
  ) : null;
}

function Widget({ id, view }: { id: string; view: WidgetView }) {
  const htmlId = useId();
  const node = view.nodes.get(id);
  if (!node) return null;
  const get = (name: string) => view.value(node[name]);
  const text = (name: string) => string(get(name));
  const render = (child: unknown) => typeof child === "string" ? <Widget key={child} id={child} view={view} /> : null;
  const children = () => ids(get("children")).map(render);
  const label = text("label");
  const disabled = view.disabled || get("disabled") === true;
  const locked = disabled || !binding(node.value)?.length;
  const change = (next: unknown) => view.change(node.value, next);

  switch (node.component) {
    case "Column": return <div className="flex min-w-0 flex-col gap-3">{children()}</div>;
    case "Row": return <div className="flex min-w-0 flex-wrap items-start gap-3">{children()}</div>;
    case "Grid": return <Grid>{children()}</Grid>;
    case "Card": return <SettingsCard padded split={false}>{text("title") && <h3 className="text-base font-medium">{text("title")}</h3>}{children()}</SettingsCard>;
    case "Section": return <Section title={text("title")}>{children()}</Section>;
    case "Title": return <h3 className="text-base font-medium wrap-anywhere">{text("text")}</h3>;
    case "Text": {
      const variant = text("variant");
      if (variant === "h1" || variant === "h2" || variant === "h3") return <h3 className="text-base font-medium wrap-anywhere">{text("text")}</h3>;
      return <p className={variant === "caption" ? "text-xs whitespace-pre-wrap wrap-anywhere text-muted-foreground" : "text-sm whitespace-pre-wrap wrap-anywhere"}>{text("text")}</p>;
    }
    case "Divider": return <hr className="w-full border-divider" />;
    case "Button": return <Button className="w-fit max-w-full" variant={text("variant") === "secondary" ? "secondary" : "default"} disabled={disabled || !string(eventOf(node).name)} onClick={() => view.submit(node)}>{label}</Button>;
    case "CheckBox": return <CheckboxRow label={label} checked={get("value") === true} disabled={locked} onCheckedChange={change} />;
    case "Switch": return (
      <div className="flex items-center gap-2 text-sm">
        <Switch id={htmlId} checked={get("value") === true} disabled={locked} onCheckedChange={change} />
        <label htmlFor={htmlId}>{label}</label>
      </div>
    );
    case "TextField":
    case "TextArea": {
      const props = { id: htmlId, value: text("value"), disabled: locked, placeholder: text("placeholder") };
      return (
        <div className="flex min-w-0 flex-col gap-1 text-sm">
          <label htmlFor={htmlId}>{label}</label>
          {node.component === "TextField" ? <Input {...props} onValueChange={change} /> : <Textarea {...props} onChange={event => change(event.currentTarget.value)} />}
        </div>
      );
    }
    case "RadioGroup": return (
      <RadioGroup aria-label={label} value={text("value")} disabled={locked} onValueChange={change} className="flex flex-col gap-2">
        {label && <span className="text-sm">{label}</span>}
        {options(get("options")).map(option => <label key={option.value} className="flex items-center gap-2 text-sm"><Radio value={option.value} />{option.label}</label>)}
      </RadioGroup>
    );
    case "Select": return (
      <div className="flex min-w-0 flex-col gap-1 text-sm">
        <label htmlFor={htmlId}>{label}</label>
        <Select id={htmlId} label={label} value={text("value")} options={options(get("options"))} disabled={locked} onChange={change} placeholder="Choose" align="start" />
      </div>
    );
    case "SegmentedControl": return <Segmented label={label} value={text("value")} options={options(get("options"))} disabled={locked} onChange={change} fill />;
    case "Tabs": return <Tabs label={label || "Tabs"} tabs={records(get("tabs"))} render={render} />;
    case "Accordion": return (
      <div className="flex min-w-0 flex-col gap-2">
        {records(get("items")).map((item, index) => (
          <Collapsible key={index}>
            <CollapsibleTrigger className="group flex max-w-full cursor-pointer items-center gap-2 rounded-control text-start text-sm focus-visible:focus-ring">
              <ChevronRightAlt className="size-icon-sm shrink-0 chevron-motion group-aria-expanded:rotate-90" />
              <span className="wrap-anywhere">{string(item.title)}</span>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="flex min-w-0 flex-col gap-2 ps-5 pt-2">
                {typeof item.text === "string" && <p className="text-sm whitespace-pre-wrap wrap-anywhere text-muted-foreground">{item.text}</p>}
                {render(item.child)}
              </div>
            </CollapsibleContent>
          </Collapsible>
        ))}
      </div>
    );
    case "Table": return <Table title={text("title")} {...table(get("columns"), get("rows"))} />;
    default: return null;
  }
}
