import { RollPanel } from "./forge/RollPanel";
import { PresetPanel } from "./forge/PresetPanel";
import { PluginGate } from "./plugin/PluginGate";

export function App() {
  const presets = new URLSearchParams(location.search).get("view") === "presets";
  return <PluginGate>{presets ? <PresetPanel /> : <RollPanel />}</PluginGate>;
}
