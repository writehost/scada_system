"""Compile the approved design's markup to inert React data and its model to ESM.

No support.js, eval, iframe, or HTML injection is used by the application.
Run from the repository root: python edi-app/scripts/import-flow-design.py
"""
from html.parser import HTMLParser
from pathlib import Path
import json
import re

SOURCE = Path(__file__).resolve().parents[2] / "docs/design/scada-flow/project"
TARGET = Path(__file__).resolve().parents[1] / "components/flow/generated"
SCREENS = {
    "overview": "Main", "builder": "Builder", "integrations": "Integrations",
    "templates": "Templates", "runtime": "Monitoring", "cloud": "Tenancy",
    "mobile-runtime": "MobileMonitor", "mobile-alerts": "MobileAlerts", "mobile-control": "MobileControl",
}
ROUTES = {value + ".dc.html": "/flow" + ("" if key == "overview" else "/" + key) for key, value in SCREENS.items()}


class DesignParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = {"tag": "root", "attrs": {}, "children": []}
        self.stack = [self.root]
        self.active = False

    def handle_starttag(self, tag, attrs):
        if tag == "x-dc":
            self.active = True
            return
        if not self.active:
            return
        values = dict(attrs)
        if "href" in values:
            values["href"] = ROUTES.get(values["href"], values["href"])
        node = {"tag": tag, "attrs": values, "children": []}
        self.stack[-1]["children"].append(node)
        if tag not in {"input", "img", "link", "meta", "br", "hr", "source", "wbr"}:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if self.stack[-1]["tag"] == tag:
            self.stack.pop()

    def handle_endtag(self, tag):
        if tag == "x-dc":
            self.active = False
            return
        if self.active and len(self.stack) > 1 and self.stack[-1]["tag"] == tag:
            self.stack.pop()

    def handle_data(self, data):
        if self.active and (data.strip() or (data and "\n" not in data and "\r" not in data)):
            self.stack[-1]["children"].append(data)


TARGET.mkdir(parents=True, exist_ok=True)
for screen, filename in SCREENS.items():
    text = (SOURCE / (filename + ".dc.html")).read_text(encoding="utf-8")
    parser = DesignParser()
    parser.feed(text)
    css = "\n".join(re.findall(r"<style>([\s\S]*?)</style>", text))
    css = re.sub(r"\bbody\s*\{", ":scope{", css)
    fonts = re.findall(r'<link rel="stylesheet" href="([^"]+)"', text)
    script = re.search(r'<script type="text/x-dc"[^>]*>([\s\S]*?)</script>', text).group(1).strip()
    nodes = [n for n in parser.root["children"] if not isinstance(n, dict) or n["tag"] != "helmet"]
    data = {"nodes": nodes, "css": css, "fonts": [f.replace("&amp;", "&") for f in fonts]}
    (TARGET / (screen + ".json")).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if screen == "builder":
        # Add editing/search state without altering the approved graph and node catalogue.
        script = script.replace("env: 'production'", "env: 'production', query: '', fieldEdits: {}, extraLogs: []")
        script = script.replace("fields: n.fields.map(([k, v])", "fields: n.fields.map(([k, original])")
        script = script.replace("=> ({ k, v, cls:", "=> { const v = s.fieldEdits[n.id + ':' + k] ?? original; return ({ k, v, cls:")
        script = script.replace("? 'mono' : '' })),", "? 'mono' : '' }); }),")
        script = script.replace("blocks: c.blocks.map", "blocks: c.blocks.filter(([name, id]) => !s.query || (name + ' ' + id).toLowerCase().includes(s.query.toLowerCase())).map")
        script = script.replace("logs: LOGS.map", "logs: [...s.extraLogs, ...LOGS].map")
        preamble, component = script.split("class Component", 1)
        component = component.replace("    const pos = {};", "    this.nodes = NODES.map(n => ({...n})); this.wires = WIRES.map(w => [...w]);\n    const pos = {};")
        component = component.replace("NODES.", "this.nodes.").replace("WIRES.", "this.wires.")
        component = component.replace("this.nodes = this.nodes.map", "this.nodes = NODES.map").replace("this.wires = this.wires.map", "this.wires = WIRES.map")
        component = component.replace("  status(n) {", """  loadTemplate(template) {
    const points = [[12,96],[240,196],[468,196],[702,96],[702,400]];
    this.nodes = template.steps.map(([title, block], i) => ({
      ...NODES[i], id: 'n' + (i + 1), title, kicker: block.toUpperCase(), sub: block,
      status: 'run', trigger: i === 0, isSwitch: false,
      fields: [['Block',block],['Template',template.name],['Mode','Local demo']],
      x: points[i][0], y: points[i][1], payload: JSON.stringify({demo:true, block}, null, 2),
      icon: block.startsWith('notify') ? 'notify' : block.startsWith('code') ? 'code' : block.startsWith('plc') ? 'plc' : block.includes('printer') ? 'printer' : block.startsWith('wms') ? 'warehouse' : 'logic'
    }));
    this.wires = this.nodes.slice(1).map((n,i) => ['w' + (i + 1), this.nodes[i].id, n.id, 'out']);
    const pos = {}, enabled = {};
    this.nodes.forEach(n => { pos[n.id] = {x:n.x,y:n.y}; enabled[n.id] = true; });
    this.setState({pos,enabled,selected:'n1',fieldEdits:{},name:template.name});
  }
  status(n) {""")
        component = component.replace("      nodes, w, sel, cats, envs,", "      flowName: s.name || 'receiving.line-2', nodes, w, sel, cats, envs,")
        script = preamble + "class Component" + component
        script += "\nexport { NODES, WIRES };\n"
    if screen == "templates":
        script = script.replace("      name: cur.name,", "      id: cur.id, name: cur.name,")
        script += "\nexport { T };\n"
    (TARGET / (screen + ".model.js")).write_text('import { DCLogic } from "../model.js";\n' + script + "\nexport default Component;\n", encoding="utf-8")
    (TARGET / (screen + ".model.d.ts")).write_text('import { DCLogic } from "../model.js";\ndeclare class Component extends DCLogic {}\nexport default Component;\n', encoding="utf-8")
print("Imported", len(SCREENS), "approved screens")

with (TARGET / "builder.model.d.ts").open("a", encoding="utf-8") as declaration:
    declaration.write("export const NODES: Array<{id: string; title: string; x: number; y: number; fields: Array<[string,string]>}>;\nexport const WIRES: Array<[string,string,string,\"out\"|\"o1\"|\"o2\"]>;\n")

with (TARGET / "builder.model.d.ts").open("a", encoding="utf-8") as declaration:
    declaration.write("export type SourceNode = typeof NODES[number];\nexport interface TemplateSpec { id: string; name: string; steps: Array<[string,string]> }\n")
with (TARGET / "templates.model.d.ts").open("a", encoding="utf-8") as declaration:
    declaration.write('export const T: Array<{id: string; name: string; steps: Array<[string,string]>}>;\n')
