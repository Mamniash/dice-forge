import { RollPanel } from "./forge/RollPanel";
import { PluginGate } from "./plugin/PluginGate";

export function App() {
  return <PluginGate><RollPanel /></PluginGate>;
}
