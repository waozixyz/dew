import { signal } from "ziran";
import { Snackbar } from "ziran/mui/snackbar";
import { systemTheme } from "ziran/mui/system";
import { Topup } from "./client";
import { createDewService, DewLaunch } from "./service";
import { fill, topupCopy } from "./copy";
import type { DewHost } from "./host";
import { succeeded } from "./host";
import {
  Balance,
  DewFormat,
  Piconero,
  amount,
  balanceText,
  dewAtLeast,
  dollars as dollarText,
  fields,
  packAtomic,
  payPalCents,
  text,
  topupIntent,
  typedDew,
  usdValue
} from "./model";
import { ReferralReceipt } from "./referral";
import { referralCopy } from "./referral-copy";
import "ziran/mui/palette.css";
import "ziran/mui/foundation.css";
import "ziran/mui/typography.css";
import "ziran/mui/controls.css";
import "ziran/mui/surfaces.css";
import "./dew.css";

// Dew's own surfaces for each scheme. The header keeps its colors in both.
const LIGHT = {
  window: "#f1f7fa",
  tokens:
    "--mui-background:#f1f7fa;--mui-surface:#ffffff;--mui-surface-container:#eaf3f7;" +
    "--mui-text:#0f2630;--mui-text-secondary:#48626d;" +
    "--mui-divider:#d3e2e9;--mui-outline:#b9cfd9;" +
    "--mui-field:#ffffff;--mui-field-text:#0f2630;"
};
const DARK = {
  window: "#0b161b",
  tokens:
    "--mui-background:#0b161b;--mui-surface:#12242c;--mui-surface-container:#1a323c;" +
    "--mui-text:#e8f3f7;--mui-text-secondary:#a7c2cc;" +
    "--mui-divider:#27434f;--mui-outline:#3b5b68;" +
    "--mui-field:#0f1f26;--mui-field-text:#e8f3f7;" +
    "--mui-primary-main:#5cc8e6;--mui-primary-contrast:#06222c;" +
    "--mui-primary-hover:#7ad5ee;--mui-primary-pressed:#93def2;" +
    "--mui-primary-container:#12465a;--mui-primary-on-container:#d3f1fb;" +
    "--mui-secondary-main:#4fd1c1;--mui-secondary-contrast:#052a26;" +
    "--mui-secondary-hover:#6fdccf;--mui-secondary-pressed:#8be5da;"
};

/**
 * One shared Dew view: the controller, the referral dashboard and the payment
 * screens. The installed entry and the standalone fixture entry both render
 * this view; they only differ in where the host and launch data come from.
 */
export function createDewView(host: DewHost, launch: DewLaunch) {
  const core = createDewService(host, launch);
  const dew = core.dew;
  // Dew blue on the system's light or dark scheme, with rounder surfaces.
  const appearance = systemTheme({
    palette: { primary: "#0f7a9e", secondary: "#147d72" },
    radius: 12,
    buttonRadius: 24
  });
  const scheme = () => (appearance.className().includes("mui-dark") ? DARK : LIGHT);
  const hint = core.hint;
  const reference = core.reference;
  const language = signal(text(fields(launch.query).lang) || "en");
  const referralsOpen = core.referralsOpen;
  const selected = signal("500");
  const manual = core.manual;
  const review = core.review;
  const receipt = signal<ReferralReceipt>({
    status: "",
    welcomeUnits: 0,
    receiptID: ""
  });
  const view = signal<Topup | undefined>(undefined);
  const copied = signal(false);
  const dashboard = signal<unknown>(null);
  const cursor = signal("");
  let lastView = "";
  let lastDashboard = "";
  let dashboardOwner = "";
  let dashboardAt = 0;
  let lastFrame = -1000;

  function update(time: number): boolean {
    if (time - lastFrame < 250) {
      return false;
    }
    lastFrame = time;
    const next = dew.topup(time, typedDew(selected.value), hint, reference);
    const encoded = JSON.stringify(next);
    let changed = encoded !== lastView;
    if (changed) {
      lastView = encoded;
      view.value = next;
      language.value = text(fields(launch.query).lang) || next.profile.language || "en";
    }
    if (dashboardOwner !== next.profile.accountID) {
      dashboardOwner = next.profile.accountID;
      dashboard.value = null;
      cursor.value = "";
      lastDashboard = "";
      dashboardAt = 0;
      copied.value = false;
      review.value = undefined;
      receipt.value = { status: "", welcomeUnits: 0, receiptID: "" };
      changed = true;
    }
    if (referralsOpen.value && next.balance.connected) {
      if (time >= dashboardAt && receipt.value.status !== "pending") {
        const response = dew.referrals(cursor.value);
        if (response.state !== "pending") {
          dashboardAt = time + (succeeded(response) ? 30000 : 10000);
        }
        const encodedDashboard = succeeded(response)
          ? JSON.stringify(response.body)
          : "";
        if (encodedDashboard !== "" && encodedDashboard !== lastDashboard) {
          lastDashboard = encodedDashboard;
          dashboard.value = response.body;
          changed = true;
        }
      }
      if (receipt.value.status === "pending") {
        const completed = dew.pollReferral();
        if (completed.status !== "pending") {
          receipt.value = completed;
          dashboardAt = 0;
          changed = true;
        }
      }
    }
    return changed;
  }

  function frame(time: number): boolean {
    const themeChanged = appearance.frame(time);
    return update(time) || themeChanged;
  }

  function submitReferral(): void {
    const confirmed = review.value;
    if (!confirmed) {
      return;
    }
    receipt.value = dew.acceptReferral(confirmed);
    dashboardAt = 0;
    review.value = undefined;
  }

  function Note(props: { children: unknown }) {
    return <p className="mui-alert mui-info dew-status">{props.children}</p>;
  }

  /** The current outcome of an invitation, or nothing. */
  function referralNotice(): string {
    const words = referralCopy(language.value);
    const result = receipt.value;
    return result.receiptID !== ""
      ? fill(words.received, DewFormat(result.welcomeUnits))
      : result.status === "pending"
        ? words.pending
        : result.status !== ""
          ? words.failed
          : "";
  }

  /** The payment data that could not be loaded, or nothing. */
  function paymentProblem(): string {
    const copy = topupCopy(language.value);
    const current = view.value;
    if (current === undefined || referralsOpen.value || !current.fundingAllowed) {
      return "";
    }
    return current.payPalState === "price"
      ? copy.paypal_price
      : current.payPalState === "limit"
        ? copy.paypal_limit
        : current.payPalState === "failed"
          ? copy.paypal_error
          : current.addressState === "invalid"
            ? copy.account_invalid
            : current.addressState === "failed"
              ? copy.address_retry
              : current.rateFailed && !current.funding && !current.rates
                ? fill(copy.node_retry, "10")
                : "";
  }

  function Notices() {
    const close = () => topupCopy(language.value).close;
    return (
      <div>
        <Snackbar
          id="dew-referral-status"
          open={() => referralNotice() !== ""}
          message={referralNotice}
          closeLabel={close}
          autoHideDuration={8000}
        />
        <Snackbar
          id="dew-payment-problem"
          open={() => paymentProblem() !== ""}
          message={paymentProblem}
          closeLabel={close}
          autoHideDuration={8000}
        />
      </div>
    );
  }

  function Referrals(props: { connected: boolean }) {
    const words = referralCopy(language.value);
    const copy = topupCopy(language.value);
    const confirmed = review.value;
    const result = receipt.value;
    const data = fields(dashboard.value);
    const summary = fields(data.summary);
    const page = fields(data.page);
    const people = Array.isArray(page.accepted) ? (page.accepted as unknown[]) : [];
    const expectedUrl = "https://dew.waozi.xyz/invite/" + text(summary.code);
    const invite =
      summary.authority === "https://api.waozi.xyz" &&
      summary.account_id === dashboardOwner &&
      summary.invite_url === expectedUrl
        ? expectedUrl
        : "";
    const funded = view.value ? view.value.fundingAllowed : hint.fundingAllowed;
    const bound = invite !== "" && text(summary.referrer_id) !== "";
    return (
      <section className="mui-card mui-card-outlined dew-card">
        <h2 className="mui-h6">{words.title}</h2>
        {!funded && <p>{words.restricted}</p>}
        {invite !== "" && (
          <div className="dew-stack">
            <p className="dew-address">{invite}</p>
            <div className="dew-actions">
              <button className="mui-filled" onClick={() => host.transfer.copy(invite)}>
                {words.share}
              </button>
            </div>
            <div className="dew-facts">
              <span className="mui-chip">
                {fill(words.accepted, String(amount(summary.accepted_count)))}
              </span>
              <span className="mui-chip mui-primary">
                {fill(words.earned, DewFormat(amount(summary.earned_units)))}
              </span>
            </div>
            <ul className="dew-list">
              {people.map((item, index) => {
                const person = fields(item);
                const id = text(person.account_id);
                return (
                  <li key={id + String(index)}>
                    {text(person.display_name) || id} · {text(person.accepted_at)}
                  </li>
                );
              })}
            </ul>
            {text(page.next_cursor) !== "" && (
              <div className="dew-actions">
                <button
                  className="mui-text"
                  onClick={() => {
                    cursor.value = text(page.next_cursor);
                    dashboardAt = 0;
                  }}
                >
                  {words.next}
                </button>
              </div>
            )}
          </div>
        )}
        {bound ? (
          <p>{words.bound}</p>
        ) : (
          <div className="dew-form">
            <label className="mui-form-label" htmlFor="dew-invite-code">
              {words.code}
            </label>
            <input
              id="dew-invite-code"
              type="text"
              value={manual.value}
              onInput={(value) => {
                manual.value = value;
                review.value = undefined;
              }}
            />
            {!props.connected && <p className="dew-note">{words.terms}</p>}
            {props.connected && !confirmed && (
              <div className="dew-actions">
                <button
                  className="mui-filled"
                  disabled={manual.value === "" || result.status === "pending"}
                  onClick={() => {
                    review.value = dew.reviewReferral(manual.value, hint);
                  }}
                >
                  {words.review}
                </button>
              </div>
            )}
            {confirmed && (
              <div>
                <p>
                  {words.code} · {confirmed.code}
                </p>
                <p className="dew-note">{words.terms}</p>
                <div className="dew-actions">
                  <button className="mui-filled" onClick={submitReferral}>
                    {words.accept}
                  </button>
                  <button
                    className="mui-text"
                    onClick={() => {
                      review.value = undefined;
                    }}
                  >
                    {copy.back}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    );
  }

  function PayPalCard(props: { current: Topup; dew: number }) {
    const { current, dew: size } = props;
    const copy = topupCopy(language.value);
    const offer = current.payPal;
    if (!offer || (!offer.available && offer.payments.length === 0)) {
      return null;
    }
    const cents =
      current.rates && size >= offer.minimumDew && size <= offer.maximumDew
        ? payPalCents(size, current.rates)
        : -1;
    return (
      <section className="mui-card mui-card-outlined dew-card" id="dew-paypal">
        <h2 className="mui-h6">{copy.pay_paypal}</h2>
        {offer.available && cents > 0 && (
          <div className="dew-actions">
            <button
              className="mui-filled"
              disabled={current.payPalState === "opening"}
              onClick={() => dew.buyWithPayPal(size, language.value)}
            >
              {fill(copy.paypal_buy, dollarText(cents))}
            </button>
          </div>
        )}
        {offer.available && cents <= 0 && (
          <p className="dew-note">
            {fill(
              copy.paypal_range,
              String(offer.minimumDew),
              String(offer.maximumDew)
            )}
          </p>
        )}
        {offer.payments.length > 0 && (
          <div>
            <h3 className="mui-subtitle2">{copy.activity}</h3>
            <ul className="dew-list">
              {offer.payments.map((payment) => {
                const template =
                  payment.status === "credited"
                    ? copy.paypal_credited
                    : payment.status === "refunded"
                      ? copy.paypal_refunded
                      : payment.status === "failed"
                        ? copy.paypal_failed
                        : copy.paypal_pending;
                return (
                  <li key={payment.id}>
                    {payment.day}{" "}
                    {fill(template, dollarText(payment.cents), String(payment.dew))}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>
    );
  }

  function Payments(props: { current: Topup | undefined }) {
    const current = props.current;
    const copy = topupCopy(language.value);
    const words = referralCopy(language.value);
    const funding = current ? current.funding : undefined;
    if (current && current.addressState === "invalid") {
      return null;
    }
    const rate = funding
      ? funding.rate
      : current && current.rates
        ? current.rates.rate
        : undefined;
    const dewAmount = typedDew(selected.value);
    const intent =
      current && current.funding
        ? topupIntent(
            current.funding,
            dewAmount,
            language.value,
            current.fundingAllowed
          )
        : undefined;
    const atomic = rate ? packAtomic(dewAmount, rate) : -1;
    const dollars = usdValue(
      atomic,
      current && current.rates ? current.rates.usdCents : 0
    );
    const minimum = intent
      ? intent.minimumDew
      : rate
        ? Math.max(100, dewAtLeast(10000000000, rate))
        : 100;
    const confirmed = funding ? funding.confirmations : 0;
    // Paying needs an address: your own after sign-in, or a top-up link's.
    const paying =
      reference !== "" || (current !== undefined && current.balance.connected);
    return (
      <div className="dew-sections">
        {reference !== "" && funding && (
          <Note>
            {fill(copy.guest_for, funding.alias || funding.account)} {copy.guest_hint}
          </Note>
        )}
        <section className="mui-card mui-card-outlined dew-card">
          <h2 className="mui-h6">{copy.how_much}</h2>
          <div className="dew-packs">
            {[100, 500, 1000, 5000].map((size) => (
              <button
                className={
                  selected.value === String(size) ? "mui-filled" : "mui-outlined"
                }
                aria-pressed={selected.value === String(size)}
                key={String(size)}
                onClick={() => {
                  selected.value = String(size);
                }}
              >
                {size} Dew
              </button>
            ))}
          </div>
          <div className="dew-form">
            <label className="mui-form-label" htmlFor="dew-amount">
              {copy.other_amount}
            </label>
            <input
              id="dew-amount"
              type="text"
              inputMode="numeric"
              value={selected.value}
              onInput={(value) => {
                selected.value = value;
              }}
            />
          </div>
          {rate && (
            <p className="dew-quote">
              {atomic > 0
                ? fill(
                    copy.amount,
                    String(dewAmount),
                    DewFormat(atomic, Piconero, "XMR")
                  )
                : copy.choose_amount}
              {dollars !== "" && " · " + fill(copy.about, dollars)}
            </p>
          )}
        </section>
        {current && <PayPalCard current={current} dew={dewAmount} />}
        {paying && (
          <section className="mui-card mui-card-outlined dew-card">
            <h2 className="mui-h6">{copy.pay_monero}</h2>
            <p className="dew-note">{copy.any_amount}</p>
            {intent && (
              <div>
                <p className="dew-address">{intent.address}</p>
                <div className="dew-actions">
                  <button
                    className="mui-filled"
                    onClick={() => {
                      host.transfer.copy(intent.address);
                      copied.value = true;
                    }}
                  >
                    {copied.value ? copy.copied : copy.copy_address}
                  </button>
                  <button
                    className="mui-outlined"
                    onClick={() => host.transfer.open(intent.monero)}
                  >
                    {words.wallet}
                  </button>
                </div>
                <p className="dew-note">
                  {fill(copy.confirmations, String(confirmed), String(confirmed * 2))}
                </p>
              </div>
            )}
            {current && current.addressState === "failed" && (
              <div className="dew-actions">
                <button className="mui-outlined" onClick={dew.retry}>
                  {copy.retry_now}
                </button>
              </div>
            )}
            {current && current.deposits && current.deposits.length > 0 && (
              <div>
                <h3 className="mui-subtitle2">{copy.activity}</h3>
                <ul className="dew-list">
                  {current.deposits.map((deposit, index) => {
                    const size = DewFormat(deposit.atomic, Piconero, "XMR");
                    const message =
                      deposit.status === "credited"
                        ? fill(copy.deposit_credited, size, DewFormat(deposit.units))
                        : deposit.status === "confirmed"
                          ? fill(copy.deposit_confirmed, size)
                          : deposit.status === "below_minimum"
                            ? fill(copy.deposit_below, size)
                            : deposit.status === "double_spend"
                              ? fill(copy.deposit_double, size)
                              : fill(
                                  copy.deposit_confirming,
                                  size,
                                  String(deposit.confirmations),
                                  String(confirmed)
                                );
                    return (
                      <li key={String(index)}>
                        {deposit.day} {message}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        )}
        {paying && (
          <section className="mui-card mui-card-outlined dew-card">
            <h2 className="mui-h6">{copy.other_coin}</h2>
            <p className="dew-note">{copy.other_coin_body}</p>
            {intent && intent.trocador && (
              <div>
                <div className="dew-actions">
                  <button
                    className="mui-filled mui-secondary"
                    onClick={() => host.transfer.open(intent.trocador)}
                  >
                    {fill(copy.pay_other, String(dewAmount))}
                  </button>
                </div>
                <p className="dew-note">{fill(copy.fee, String(dewAmount))}</p>
              </div>
            )}
            {funding && !(intent && intent.trocador) && (
              <p>
                {fill(
                  copy.minimum,
                  String(minimum),
                  DewFormat(10000000000, Piconero, "XMR")
                )}
              </p>
            )}
          </section>
        )}
      </div>
    );
  }

  function App() {
    const current = view.value;
    const copy = topupCopy(language.value);
    const words = referralCopy(language.value);
    const linked: Balance = current ? current.balance : { connected: false, units: 0 };
    const known = linked.connected && linked.units >= 0;
    const plans = current && current.account ? current.account.plans : [];
    const fundingAllowed = current ? current.fundingAllowed : hint.fundingAllowed;
    return (
      <main
        className={"dew " + appearance.className()}
        style={appearance.style() + scheme().tokens}
        lang={copy.language}
        onFrame={frame}
      >
        <div className="dew-page">
          <header className="dew-hero">
            <div className="dew-brand">
              <span className="dew-drop" aria-hidden="true" />
              <h1>Dew</h1>
            </div>
            <p className="dew-tagline">{copy.tagline}</p>
            {current && linked.connected ? (
              <div className="dew-wallet">
                <h2>{copy.balance}</h2>
                <strong className="dew-balance">
                  {balanceText(linked)}
                  {known ? " Dew" : ""}
                </strong>
                <p>
                  {fill(
                    copy.signed_in_as,
                    current.profile.name || current.profile.accountID
                  )}
                </p>
              </div>
            ) : reference === "" && !referralsOpen.value ? (
              <p className="dew-wallet">{copy.sign_in_title}</p>
            ) : undefined}
            <div className="dew-actions">
              <button
                className={
                  "mui-filled dew-hero-main" + (linked.connected ? "" : " mui-large")
                }
                onClick={() => {
                  if (current && linked.connected) {
                    host.account.openProfile(current.profile.accountID);
                  } else {
                    host.account.signIn();
                  }
                }}
              >
                {linked.connected ? copy.profile : copy.sign_in}
              </button>
              <button
                className="mui-outlined dew-hero-other"
                onClick={() => {
                  referralsOpen.value = !referralsOpen.value;
                  dashboardAt = 0;
                }}
              >
                {referralsOpen.value ? copy.back : copy.referrals}
              </button>
            </div>
          </header>
          {referralsOpen.value ? (
            <Referrals connected={linked.connected} />
          ) : fundingAllowed ? (
            <Payments current={current} />
          ) : (
            <Note>{words.restricted}</Note>
          )}
          {!referralsOpen.value &&
            current &&
            current.account &&
            current.account.storageEnabled &&
            plans.length > 0 && (
              <section className="mui-card mui-card-outlined dew-card">
                <h2 className="mui-h6">{words.plans}</h2>
                <ul className="dew-list">
                  {plans.map((plan) => (
                    <li key={plan.size}>
                      {plan.size} · {fill(words.month, DewFormat(plan.monthlyUnits))} ·{" "}
                      {fill(words.year, DewFormat(plan.yearlyUnits))}
                    </li>
                  ))}
                </ul>
              </section>
            )}
        </div>
        <Notices />
      </main>
    );
  }

  return {
    App,
    frame,
    appearance,
    background: () => scheme().window,
    controller: dew,
    hint,
    reference,
    referralsOpen,
    manual,
    review,
    api: core.api,
    frameTime: () => lastFrame
  };
}
