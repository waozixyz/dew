import { EntityHostBack, EntityHostFrame, EntityHostReferrals, EntityHostSave, EntityHostTopUpRequested } from "entity/native_host";
import { topup_copy } from "topup";
import { Rectangle } from "kryon/geometry";
import { ColorFromPacked } from "kryon/drawing_props";
import { Session } from "kryon/session";
import { KeyEscape } from "kryon/input_protocol";
import { Input } from "kryon/text_field";
import { Box } from "kryon/tsx/box";
import { Button } from "kryon/tsx/button";
import { Text } from "kryon/tsx/text";

export interface ProfileResult { ok: boolean; visible: boolean; }

export function ProfileFrame(session: Session, viewport: Rectangle, key: s32, modifiers: s32, input: Input,
    background: u32, referralOnly: boolean): ProfileResult {
    <Box session={session} props={{key: u64(49003n),
        bounds: {x: viewport.x, y: viewport.y, width: viewport.width, height: 56}, fill: ColorFromPacked(background)}}/>;
    if (!EntityHostFrame(session, {x: viewport.x, y: viewport.y + 56.0, width: viewport.width,
        height: viewport.height - 56.0}, key, modifiers, input, true)) {
        return {ok: false, visible: true};
    }
    <Text session={session} props={{key: u64(49002n), text: topup_copy.profile, size: s32(20),
        bounds: {x: 100, y: 12, width: viewport.width - 200.0, height: 36}}}/>;
    const back = Button({session: session, props: {key: u64(49001n), id: s32(49001), label: topup_copy.back,
        bounds: {x: 8, y: 6, width: 92, height: 44}}});
    let visible = true;
    if ((back || key === s32(KeyEscape)) && !EntityHostBack() && EntityHostSave()) {
        if (referralOnly) { EntityHostReferrals(""); } else { visible = false; }
    }
    if (EntityHostTopUpRequested() && EntityHostSave() && !referralOnly) { visible = false; }
    return {ok: true, visible: visible};
}
