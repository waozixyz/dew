import * as Dew from "topup";
import { DewAtomic, DewAtLeast, Fill, TROCADOR_MINIMUM_ATOMIC } from "topup_model";
import { EntityDewStatus, EntityHostDewStatus } from "entity/native_host";
import { Rectangle } from "kryon/geometry";
import { Session } from "kryon/session";
import { ColorFromPacked } from "kryon/drawing_props";
import { WidgetPalette } from "kryon/widget_palette";
import { ButtonTone, ButtonEmphasis } from "kryon/control_props";
import * as NativeText from "kryon/text";
import * as NativeField from "kryon/text_field";
import * as NativeScroll from "kryon/scroll";
import { TextHeight } from "kryon/text_measure";
import { SystemClipboardSet } from "kryon/system_clipboard";
import { OpenUri } from "kryon/open_uri";
import { TextUntilNul } from "std/text_buffer";
import { FormatInteger } from "std/number_text";
import { Box } from "kryon/tsx/box";
import { Button } from "kryon/tsx/button";
import { Scroll } from "kryon/tsx/scroll";
import { SvgIcon } from "kryon/tsx/svg_icon";
import { Text } from "kryon/tsx/text";
import { ControlledTextField } from "kryon/tsx/text_field";

const dropShape: string = "S1.7rr:M12 3C10 6 5 11 5 15C5 24 19 24 19 15C19 11 14 6 12 3ZM8 15C8 18 10 19 12 19";
let scrollOffset: s32 = s32(0);
let contentHeight: float32 = float32(1600);
let balanceHeight: float32 = float32(180);
let amountHeight: float32 = float32(200);
let moneroHeight: float32 = float32(420);
let otherCoinHeight: float32 = float32(260);
let activityHeight: float32 = float32(160);
let copiedUntil: float64 = 0.0;

export function DewPalette(): WidgetPalette {
    return nativeInit<WidgetPalette>({background: u32(0x0e1a20ffn), base: u32(0x223a45ffn),
        text: u32(0xe8f3f7ffn), selected: u32(0x2f9fc4ffn), selected_text: u32(0xffffffffn),
        border: u32(0x3a5562ffn), danger: u32(0xff8a7affn), warning: u32(0xffca0cffn),
        success: u32(0x4cc38affn), material: true});
}

export function TopupScreen(session: Session, viewport: Rectangle, input: NativeField.Input, now: float64): Dew.TopupAction {
    <Box session={session} props={{key: u64(60000n), bounds: viewport, fill: ColorFromPacked(u32(0x0e1a20ffn))}}/>;
    let action = Dew.TopupAction.None;
    const scroll = <Scroll session={session} props={{key: u64(60001n), bounds: viewport,
        content_height: s32(contentHeight), scroll_offset: scrollOffset}}
        children={(area: NativeScroll.ScrollResult): void => {
            action = TopupContent(session, area.content, input, now);
        }}/>;
    scrollOffset = scroll.scroll_offset;
    return action;
}

function TopupContent(session: Session, content: Rectangle, input: NativeField.Input, now: float64): Dew.TopupAction {
    const status = EntityHostDewStatus();
    const recipient = Dew.TopupRecipientFor(status);
    const copy = Dew.topup_copy;
    const available = content.width - 32.0;
    const width = available > 560.0 ? float32(560) : available;
    const x = content.x + (content.width - width) * 0.5;
    const top = content.y + 28.0;
    let y = top;
    let action = Dew.TopupAction.None;

    <Box session={session} props={{key: u64(60002n), bounds: {x: x, y: y, width: 48, height: 48},
        fill: ColorFromPacked(u32(0x2f9fc4ffn)), radius: 24}}/>;
    <SvgIcon session={session} props={{shape: dropShape, color: ColorFromPacked(u32(0xffffffffn)),
        bounds: {x: x + 12.0, y: y + 11.0, width: 24, height: 26}}}/>;
    <Text session={session} props={{key: u64(60003n), text: "Dew", size: s32(32),
        bounds: {x: x + 62.0, y: y + 4.0, width: width - 220.0, height: 40}}}/>;
    if (Button({session: session, props: {key: u64(60004n), id: s32(60004),
        label: status.ready ? copy.profile : copy.sign_in,
        bounds: {x: x + width - 140.0, y: y + 4.0, width: 140, height: 40},
        tone: ButtonTone.ButtonToneAccent, emphasis: ButtonEmphasis.ButtonEmphasisSoft}})) {
        action = status.ready ? Dew.TopupAction.Profile : Dew.TopupAction.SignIn;
    }
    y = Line(session, u64(60005n), copy.tagline, x, y + 62.0, width, s32(17), 26.0);
    if (Button({session: session, props: {key: u64(60006n), id: s32(60006), label: copy.referrals,
        bounds: {x: x, y: y, width: width, height: 44},
        tone: ButtonTone.ButtonToneAccent, emphasis: ButtonEmphasis.ButtonEmphasisSoft}})) {
        action = Dew.TopupAction.Referrals;
    }
    const balance = BalanceCard(session, x, y + 58.0, width, status, recipient, now);
    if (balance.signIn) { action = Dew.TopupAction.SignIn; }
    y = AmountCard(session, x, balance.next + 16.0, width, input, recipient);
    const dew = Dew.TopupAmount();
    const atomic = DewAtomic(dew, recipient.rate);
    y = MoneroCard(session, x, y + 16.0, width, status, recipient, atomic, now);
    y = OtherCoinCard(session, x, y + 16.0, width, status, recipient, dew, atomic);
    y += 24.0;
    if (status.ready && status.funded && !recipient.guest && Dew.topup_deposit_count > s32(0)) {
        y = ActivityCard(session, x, y, width, recipient.funding.confirmations) + 16.0;
    }
    y = Line(session, u64(60050n), copy.footer, x, y, width, s32(15), 10.0);
    if (Button({session: session, props: {key: u64(60051n), id: s32(60051), label: "waozi.xyz",
        bounds: {x: x, y: y, width: 140, height: 40},
        tone: ButtonTone.ButtonToneAccent, emphasis: ButtonEmphasis.ButtonEmphasisGhost}})) {
        OpenUri("https://waozi.xyz/");
    }
    contentHeight = y + 64.0 - top + 28.0;
    return action;
}

interface BalanceResult { next: float32; signIn: boolean; }

function BalanceCard(session: Session, left: float32, top: float32, width: float32, status: EntityDewStatus,
    recipient: Dew.TopupRecipient, now: float64): BalanceResult {
    Card(session, u64(60010n), left, top, width, balanceHeight);
    const copy = Dew.topup_copy;
    const x = left + 18.0;
    const inner = width - 36.0;
    let y = top + 18.0;
    let signIn = false;
    let buffer = nativeInit<Dew.TopupTextBuffer>({});
    if (recipient.guest) {
        y = Line(session, u64(60019n), Fill(copy.guest_for, Dew.TopupGuestName(), "", "", nativeSlice(buffer.bytes)),
            x, y, inner, s32(18), 10.0);
    }
    if (Dew.topup_guest_state === s32(Dew.TOPUP_GUEST_INVALID)) {
        y = Line(session, u64(60009n), copy.account_invalid, x, y, inner, s32(15), 10.0);
    }
    if (!status.ready) {
        if (recipient.guest) {
            y = Line(session, u64(60012n), copy.guest_hint, x, y, inner, s32(14), 14.0);
        } else {
            y = Line(session, u64(60011n), copy.sign_in_title, x, y, inner, s32(18), 10.0);
            y = Line(session, u64(60012n), copy.sign_in_hint, x, y, inner, s32(14), 14.0);
        }
        signIn = Button({session: session, props: {key: u64(60013n), id: s32(60013), label: copy.sign_in,
            bounds: {x: x, y: y, width: inner, height: 48}, tone: ButtonTone.ButtonToneAccent}});
        y += 48.0;
    } else {
        y = Line(session, u64(60014n), copy.balance, x, y, inner, s32(14), 4.0);
        y = Line(session, u64(60015n), Dew.TopupBalanceText(status, nativeSlice(buffer.bytes)), x, y, inner, s32(34), 6.0);
        if (status.known) {
            y = Line(session, u64(60016n), Dew.WorthText(status.account.balance, recipient.rate, recipient.usd_cents,
                nativeSlice(buffer.bytes)), x, y, inner, s32(15), 8.0);
        }
        const alias = TextUntilNul(nativeSlice(status.alias));
        const who = alias === "" ? TextUntilNul(nativeSlice(status.name)) : alias;
        if (who !== "") {
            y = Line(session, u64(60017n), Fill(copy.signed_in_as, who, "", "", nativeSlice(buffer.bytes)),
                x, y, inner, s32(14), 4.0);
        }
        if (status.error) {
            const waiting = Dew.topup_retry_at > now;
            const wait = s64((Dew.topup_retry_at - now) / 1000.0) + s64(1);
            const message = waiting ? Dew.TopupAmountLabel(copy.node_retry, wait, nativeSlice(buffer.bytes)) : copy.node_error;
            y = Line(session, u64(60018n), message, x, y, inner, s32(14), 8.0);
            if (waiting) {
                if (Button({session: session, props: {key: u64(60008n), id: s32(60008), label: copy.retry_now,
                    bounds: {x: x, y: y, width: 180, height: 40},
                    tone: ButtonTone.ButtonToneAccent, emphasis: ButtonEmphasis.ButtonEmphasisSoft}})) {
                    Dew.TopupRetry();
                }
                y += 48.0;
            }
        }
    }
    y += 18.0;
    balanceHeight = y - top;
    return {next: y, signIn: signIn};
}

function AmountCard(session: Session, left: float32, top: float32, width: float32, input: NativeField.Input,
    recipient: Dew.TopupRecipient): float32 {
    Card(session, u64(60020n), left, top, width, amountHeight);
    const copy = Dew.topup_copy;
    const x = left + 18.0;
    const inner = width - 36.0;
    let y = Line(session, u64(60021n), copy.how_much, x, top + 18.0, inner, s32(21), 12.0);
    const gap = float32(8.0);
    const chip = (inner - gap * 3.0) / 4.0;
    for (let index = s32(0); index < s32(4); index += s32(1)) {
        let buffer = nativeInit<Dew.TopupTextBuffer>({});
        const selected = Dew.topup_preset === index;
        if (Button({session: session, props: {key: u64(s32(60022) + index), id: s32(60022) + index,
            label: FormatInteger(Dew.DEW_PRESETS[index], nativeSlice(buffer.bytes)),
            bounds: {x: x + float32(index) * (chip + gap), y: y, width: chip, height: 46},
            selected: selected, tone: ButtonTone.ButtonToneAccent,
            emphasis: selected ? ButtonEmphasis.ButtonEmphasisFilled : ButtonEmphasis.ButtonEmphasisOutline}})) {
            Dew.TopupSelectPreset(index);
        }
    }
    y += 56.0;
    const field = Dew.topup_field;
    const snapshot = Dew.topup_typed;
    const result = ControlledTextField({session: session, props: {key: u64(60026n), focus_id: s32(60026),
        bounds: {x: x, y: y, width: inner, height: 46}, label: copy.other_amount, placeholder: copy.other_amount_hint,
        value: TextUntilNul(nativeSlice(snapshot)), cursor: field.cursor, anchor: field.anchor,
        scroll_x: field.scroll_x, focused: field.focused, max_bytes: s32(7), max_codepoints: s32(7), numeric: true,
        input: field.focused ? input : nativeInit<NativeField.Input>({})}});
    Dew.TopupApplyAmountEdit(result);
    const dew = Dew.TopupAmount();
    let buffer = nativeInit<Dew.TopupTextBuffer>({});
    y = Line(session, u64(60027n), Dew.AmountText(dew, DewAtomic(dew, recipient.rate), recipient.usd_cents,
        nativeSlice(buffer.bytes)), x, y + 56.0, inner, s32(16), 0.0) + 18.0;
    amountHeight = y - top;
    return y;
}

function MoneroCard(session: Session, left: float32, top: float32, width: float32, status: EntityDewStatus,
    recipient: Dew.TopupRecipient, atomic: s64, now: float64): float32 {
    Card(session, u64(60030n), left, top, width, moneroHeight);
    const copy = Dew.topup_copy;
    const x = left + 18.0;
    const inner = width - 36.0;
    let y = Line(session, u64(60031n), copy.pay_monero, x, top + 18.0, inner, s32(21), 8.0);
    y = Line(session, u64(60032n), copy.any_amount, x, y, inner, s32(15), 14.0);
    if (recipient.funded) {
        const address = TextUntilNul(nativeSlice(recipient.funding.address));
        const side = WalletQr(session, Dew.TopupWallet(address, atomic), x, y, inner);
        if (side > 0.0) { y += side + 14.0; }
        y = Line(session, u64(60035n), address, x, y, inner, s32(15), 12.0);
        if (Button({session: session, props: {key: u64(60036n), id: s32(60036),
            label: now < copiedUntil ? copy.copied : copy.copy_address,
            bounds: {x: x, y: y, width: inner, height: 46},
            tone: ButtonTone.ButtonToneAccent, emphasis: ButtonEmphasis.ButtonEmphasisSoft}}) && SystemClipboardSet(address)) {
            copiedUntil = now + 2000.0;
        }
        let buffer = nativeInit<Dew.TopupTextBuffer>({});
        y = Line(session, u64(60037n), Dew.TopupConfirmationsText(recipient.funding.confirmations, nativeSlice(buffer.bytes)),
            x, y + 58.0, inner, s32(14), 0.0);
    } else if (!status.ready && Dew.topup_guest_state !== s32(Dew.TOPUP_GUEST_LOADING)) {
        y = Line(session, u64(60033n), copy.sign_in_address, x, y, inner, s32(15), 0.0);
    } else {
        y = Line(session, u64(60034n), status.error ? copy.address_retry : copy.address_loading, x, y, inner, s32(15), 0.0);
    }
    y += 18.0;
    moneroHeight = y - top;
    return y;
}

function OtherCoinCard(session: Session, left: float32, top: float32, width: float32, status: EntityDewStatus,
    recipient: Dew.TopupRecipient, dew: s64, atomic: s64): float32 {
    Card(session, u64(60040n), left, top, width, otherCoinHeight);
    const copy = Dew.topup_copy;
    const x = left + 18.0;
    const inner = width - 36.0;
    let y = Line(session, u64(60041n), copy.other_coin, x, top + 18.0, inner, s32(21), 8.0);
    y = Line(session, u64(60042n), copy.other_coin_body, x, y, inner, s32(15), 14.0);
    const link = Dew.TopupPaymentLink(recipient.funded, TextUntilNul(nativeSlice(recipient.funding.address)), atomic, dew);
    let payBuffer = nativeInit<Dew.TopupTextBuffer>({});
    const payLabel = dew > s64(0) ? Dew.TopupAmountLabel(copy.pay_other, dew, nativeSlice(payBuffer.bytes)) : copy.other_coin;
    if (Button({session: session, props: {key: u64(60043n), id: s32(60043), label: payLabel,
        bounds: {x: x, y: y, width: inner, height: 48}, tone: ButtonTone.ButtonToneAccent, disabled: link === ""}})
        && link !== "") {
        OpenUri(link);
    }
    y += 60.0;
    let buffer = nativeInit<Dew.TopupTextBuffer>({});
    const minimum = DewAtLeast(TROCADOR_MINIMUM_ATOMIC, recipient.rate);
    if (!recipient.funded && !status.ready && Dew.topup_guest_state !== s32(Dew.TOPUP_GUEST_LOADING)) {
        y = Line(session, u64(60044n), copy.sign_in_first, x, y, inner, s32(14), 6.0);
    } else if (minimum > s64(0) && dew < minimum) {
        y = Line(session, u64(60045n), Dew.TopupMinimumText(minimum, nativeSlice(buffer.bytes)), x, y, inner, s32(14), 6.0);
    }
    const fee = dew > s64(0) ? Dew.TopupAmountLabel(copy.fee, dew, nativeSlice(buffer.bytes)) : copy.opens;
    y = Line(session, u64(60046n), fee, x, y, inner, s32(14), 0.0) + 18.0;
    otherCoinHeight = y - top;
    return y;
}

function ActivityCard(session: Session, left: float32, top: float32, width: float32, confirmations: s64): float32 {
    Card(session, u64(60060n), left, top, width, activityHeight);
    const x = left + 18.0;
    const inner = width - 36.0;
    let y = Line(session, u64(60061n), Dew.topup_copy.activity, x, top + 18.0, inner, s32(21), 10.0);
    for (let index = s32(0); index < Dew.topup_deposit_count; index += s32(1)) {
        let buffer = nativeInit<Dew.TopupTextBuffer>({});
        y = Line(session, u64(s32(60063) + index), Dew.DepositText(Dew.topup_deposits[index], confirmations,
            nativeSlice(buffer.bytes)), x, y, inner, s32(15), 6.0);
    }
    y += 18.0;
    activityHeight = y - top;
    return y;
}

function Card(session: Session, key: u64, x: float32, y: float32, width: float32, height: float32): void {
    <Box session={session} props={{key: key, bounds: {x: x, y: y, width: width, height: height},
        fill: ColorFromPacked(u32(0x172a33ffn)), radius: 16}}/>;
}

function Line(session: Session, key: u64, text: string, x: float32, y: float32, width: float32, size: s32, gap: float32): float32 {
    if (text === "") { return y; }
    const props = nativeInit<NativeText.Props>({key: key, text: text, size: size,
        wrap: NativeText.Wrap.TextWrapAuto, bounds: {x: x, y: y, width: width, height: 0}});
    const height = float32(TextHeight(session, props));
    props.bounds.height = height;
    <Text session={session} props={props}/>;
    return y + height + gap;
}

function WalletQr(session: Session, wallet: string, x: float32, y: float32, width: float32): float32 {
    const qrModules = Dew.TopupQrModules(wallet);
    if (qrModules === s32(0)) { return 0.0; }
    const padded = qrModules + s32(8);
    const limit = width > 240.0 ? s32(240) : s32(width);
    const cell = limit / padded;
    if (cell < s32(1)) { return 0.0; }
    const side = float32(cell * padded);
    const left = s32(x + (width - side) * 0.5);
    const top = s32(y);
    <Box session={session} props={{key: u64(61000n), radius: 10,
        bounds: {x: float32(left), y: y, width: side, height: side}, fill: ColorFromPacked(u32(0xffffffffn))}}/>;
    for (let index = s32(0); index < Dew.topup_qr_count; index += s32(1)) {
        const rect = Dew.topup_qr_rects[index];
        <Box session={session} props={{key: u64(s32(61001) + index),
            bounds: {x: float32(left + (rect.column + s32(4)) * cell), y: float32(top + (rect.row + s32(4)) * cell),
                width: float32(rect.width * cell), height: float32(rect.height * cell)}, fill: ColorFromPacked(u32(0x000000ffn))}}/>;
    }
    return side;
}
