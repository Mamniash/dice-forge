import OBR from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import { forge } from "./trialRules";

const tool = getPluginId("target");
const mode = getPluginId("target-select");
const icons = [{ icon: "/target.svg", label: "Выбрать цель (E)" }];
const key = () => getPluginId("target/" + OBR.room.id);

export function takeTarget(): string | undefined {
  const value = localStorage.getItem(key());
  localStorage.removeItem(key());
  if (!value) return;
  const { id, expires } = JSON.parse(value);
  if (Date.now() < expires) return id;
}

export async function registerTargetTool() {
  let previous = await OBR.tool.getActiveTool();
  if (previous === tool) previous = "rodeo.owlbear.tool/move";
  OBR.tool.onToolChange(id => { if (id !== tool) previous = id; });
  OBR.scene.onReadyChange(() => localStorage.removeItem(key()));
  await OBR.tool.createMode({
    id: mode, icons,
    onActivate: () => localStorage.removeItem(key()),
    onKeyDown: (_, event) => {
      if (event.key === "Escape" && previous) void OBR.tool.activateTool(previous);
    },
    onToolClick: async (_, { target }) => {
      if (previous && previous !== tool) await OBR.tool.activateTool(previous);
      if (!target) return;
      const name = target.metadata[forge + "name"];
      if (!name || target.metadata[forge + "Z005"] == null) {
        await OBR.notification.show("У цели нет характеристик Forge!", "WARNING");
        return;
      }
      localStorage.setItem(key(), JSON.stringify({ id: target.id, expires: Date.now() + 90000 }));
      await OBR.notification.show("Цель следующего действия — " + name);
    },
  });
  await OBR.tool.create({ id: tool, defaultMode: mode, icons, shortcut: "E" });
}
