import OBR, { Player } from "@owlbear-rodeo/sdk";
import { useCallback, useEffect, useState } from "react";

import Box from "@mui/material/Box";

import { PopoverTray } from "./PopoverTray";
import { getPluginId } from "./getPluginId";
import { ExternalRolls } from "../forge/ExternalRolls";

export function PopoverTrays() {
  const [players, setPlayers] = useState<Player[]>([]);

  useEffect(() => {
    OBR.party.getPlayers().then(setPlayers);
  }, []);
  useEffect(() => OBR.party.onChange(setPlayers), []);

  const [visibleTrays, setVisibleTrays] = useState<string[]>([]);

  useEffect(() => {
    const playerIds = players.map((p) => p.connectionId);
    setVisibleTrays((visible) =>
      visible.filter((id) => playerIds.includes(id))
    );
  }, [players]);

  function handleTrayToggle(connectionId: string, shown: boolean) {
    if (shown) {
      setVisibleTrays((visible) =>
        visible.includes(connectionId) ? visible : [...visible, connectionId]
      );
    } else {
      setVisibleTrays((visible) => visible.filter((id) => id !== connectionId));
    }
  }

  function handleTrayOpen(connectionId: string) {
    if (window.BroadcastChannel) {
      OBR.action.open();
      const channel = new BroadcastChannel(getPluginId("focused-tray"));
      channel.postMessage(connectionId);
      channel.close();
    }
  }

  // Hide popover when no trays are visible
  const [externalVisible, setExternalVisible] = useState(false);
  const handleExternalVisibility = useCallback((visible: boolean) => setExternalVisible(visible), []);
  const hidden = visibleTrays.length === 0 && !externalVisible;
  useEffect(() => {
    if (hidden) {
      OBR.popover.setHeight(getPluginId("popover"), 0);
      OBR.popover.setWidth(getPluginId("popover"), 0);
    } else {
      // Height = Tray + Name + Bottom
      OBR.popover.setHeight(getPluginId("popover"), externalVisible ? 434 : 298);
      // Width = Tray + Right
      OBR.popover.setWidth(getPluginId("popover"), externalVisible ? 360 : 266);
    }
  }, [hidden, externalVisible]);

  return (
    <Box
      component="div"
      position="absolute"
      bottom="0"
      left="0"
      right="0"
      top="0"
      overflow="hidden"
    >
      {players.map((player) => (
        <PopoverTray
          key={player.connectionId}
          player={player}
          onToggle={handleTrayToggle}
          onOpen={handleTrayOpen}
        />
      ))}
      <ExternalRolls onVisibilityChange={handleExternalVisibility} />
    </Box>
  );
}
