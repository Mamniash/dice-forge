import OBR, { Item } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import { conditionIds, conditions, readConditions, toggleCondition } from "./conditions";
import { conditionIcon } from "./conditionIcons";
import "./conditionPanel.css";

export async function showConditions() {
  const id = new URLSearchParams(location.search).get("token");
  const close = () => OBR.popover.close(getPluginId("condition-panel"));
  if (!id || await OBR.player.getRole() !== "GM") return close();

  const root = document.getElementById("root")!;
  let writes = Promise.resolve();
  const buttons = conditionIds.map(condition => {
    const button = document.createElement("button");

    const icon = document.createElement("img");
    icon.src = conditionIcon(condition);
    icon.alt = "";
    button.append(icon, conditions[condition]);
    root.append(button);
    button.onclick = () => {
      writes = writes.then(() => OBR.scene.items.updateItems([id], ([token]) => {
        if (token) toggleCondition(token.metadata, condition);
      })).catch(console.error);
    };
    return button;
  });

  OBR.player.onChange(player => { if (player.role !== "GM") void close(); });
  let initialized = false;
  function refresh(items: Item[]) {
    initialized = true;
    const token = items.find(item => item.id === id);
    if (!token) return void close();
    const state = readConditions(token.metadata);
    buttons.forEach((button, index) => {
      button.setAttribute("aria-pressed", String(Boolean(state[conditionIds[index]])));
    });
  }
  OBR.scene.items.onChange(refresh);
  OBR.scene.onReadyChange(ready => { if (!ready) void close(); });
  const items = await OBR.scene.items.getItems([id]);
  if (!initialized) refresh(items);
}
