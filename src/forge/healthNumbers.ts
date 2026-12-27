import OBR, { isText } from "@owlbear-rodeo/sdk";

// 2.16.1 could leave a local text item behind if a frame update stalled.
export function clearLegacyHealthNumbers() {
  async function clear() {
    const stale = await OBR.scene.local.getItems(item => {
      if (!isText(item) || !item.attachedTo || item.layer !== "POINTER" || !item.locked || !item.disableHit) return false;
      const { style, plainText, type } = item.text;
      return type === "PLAIN" && /^[−+]\d+$/.test(plainText) && style.strokeColor === "#151420"
        && (style.fillColor === "#ff535e" || style.fillColor === "#56ef91")
        && style.fontWeight === 700 && style.strokeWidth === style.fontSize * 0.12
        && item.disableAttachmentBehavior?.join() === "ROTATION,SCALE,COPY";
    });
    if (stale.length) await OBR.scene.local.deleteItems(stale.map(item => item.id));
  }
  OBR.scene.onReadyChange(ready => { if (ready) void clear().catch(console.warn); });
  void OBR.scene.isReady().then(ready => { if (ready) return clear(); }).catch(console.warn);
}
