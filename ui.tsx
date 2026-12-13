import { signal } from "ziran";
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
  fields,
  packAtomic,
  text,
  topupIntent,
  typedDew,
  usdValue
} from "./model";
import { ReferralReceipt } from "./referral";
import { referralCopy } from "./referral-copy";
import "./dew.css";

/**
 * One shared Dew view: the controller, the referral dashboard and the payment
 * screens. The installed entry and the standalone fixture entry both render
 * this view; they only differ in where the host and launch data come from.
 */
export function createDewView(host: DewHost, launch: DewLaunch) {
  const core = createDewService(host, launch);
  const dew = core.dew;
  const appearance = systemTheme();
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

  function DewBalanceDisplay(props: { balance: Balance; label: string }) {
    const known = props.balance.connected && props.balance.units >= 0;
    return (
      <section className="dew-card">
        <h2>{props.label}</h2>
        <strong className="dew-balance">
          {balanceText(props.balance)}
          {known ? " Dew" : ""}
        </strong>
      </section>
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
      <section className="dew-card">
        <h2>{words.title}</h2>
        {!funded && <p>{words.restricted}</p>}
        {invite !== "" && (
          <div>
            <p>{invite}</p>
            <button onClick={() => host.transfer.copy(invite)}>{words.share}</button>
            <p>{fill(words.accepted, String(amount(summary.accepted_count)))}</p>
            <p>{fill(words.earned, DewFormat(amount(summary.earned_units)))}</p>
            <ul>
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
              <button
                onClick={() => {
                  cursor.value = text(page.next_cursor);
                  dashboardAt = 0;
                }}
              >
                {words.next}
              </button>
            )}
          </div>
        )}
        {bound ? (
          <p>{words.bound}</p>
        ) : (
          <div>
            <label htmlFor="dew-invite-code">{words.code}</label>
            <input
              id="dew-invite-code"
              type="text"
              value={manual.value}
              onInput={(value) => {
                manual.value = value;
                review.value = undefined;
              }}
            />
            {!props.connected && <p>{words.terms}</p>}
            {props.connected && !confirmed && (
              <button
                disabled={manual.value === "" || result.status === "pending"}
                onClick={() => {
                  review.value = dew.reviewReferral(manual.value, hint);
                }}
              >
                {words.review}
              </button>
            )}
            {confirmed && (
              <div>
                <p>
                  {words.code} · {confirmed.code}
                </p>
                <p>{words.terms}</p>
                <button onClick={submitReferral}>{words.accept}</button>
                <button
                  onClick={() => {
                    review.value = undefined;
                  }}
                >
                  {copy.back}
                </button>
              </div>
            )}
          </div>
        )}
        {result.receiptID !== "" ? (
          <p role="status">{fill(words.received, DewFormat(result.welcomeUnits))}</p>
        ) : result.status === "pending" ? (
          <p role="status">{words.pending}</p>
        ) : result.status !== "" ? (
          <p role="status">{words.failed}</p>
        ) : undefined}
      </section>
    );
  }

  function Payments(props: { current: Topup | undefined }) {
    const current = props.current;
    const copy = topupCopy(language.value);
    const words = referralCopy(language.value);
    const funding = current ? current.funding : undefined;
    if (current && current.addressState === "invalid") {
      return <p role="status">{copy.account_invalid}</p>;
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
    return (
      <div>
        {reference !== "" && funding && (
          <p>
            {fill(copy.guest_for, funding.alias || funding.account)} {copy.guest_hint}
          </p>
        )}
        <section className="dew-card">
          <h2>{copy.how_much}</h2>
          <p>{copy.choose_amount}</p>
          <div className="dew-actions">
            {[100, 500, 1000, 5000].map((size) => (
              <button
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
          <label htmlFor="dew-amount">{copy.other_amount}</label>
          <input
            id="dew-amount"
            type="text"
            inputMode="numeric"
            value={selected.value}
            onInput={(value) => {
              selected.value = value;
            }}
          />
          <p>
            {!rate
              ? current && current.rateFailed
                ? fill(copy.node_retry, "10")
                : copy.loading_rate
              : atomic > 0
                ? fill(
                    copy.amount,
                    String(dewAmount),
                    DewFormat(atomic, Piconero, "XMR")
                  )
                : copy.choose_amount}
            {dollars !== "" && " · " + fill(copy.about, dollars)}
          </p>
        </section>
        <section className="dew-card">
          <h2>{copy.pay_monero}</h2>
          <p>{copy.any_amount}</p>
          {intent ? (
            <div>
              <p className="dew-address">{intent.address}</p>
              <button
                onClick={() => {
                  host.transfer.copy(intent.address);
                  copied.value = true;
                }}
              >
                {copied.value ? copy.copied : copy.copy_address}
              </button>
              <button onClick={() => host.transfer.open(intent.monero)}>
                {words.wallet}
              </button>
              <p>
                {fill(copy.confirmations, String(confirmed), String(confirmed * 2))}
              </p>
            </div>
          ) : (
            <p>
              {current && current.addressState === "failed"
                ? copy.address_retry
                : reference !== "" || (current && current.balance.connected)
                  ? copy.address_loading
                  : copy.sign_in_address}
            </p>
          )}
          {current && current.addressState === "failed" && (
            <button onClick={dew.retry}>{copy.retry_now}</button>
          )}
          {current && current.deposits && current.deposits.length > 0 && (
            <div>
              <h3>{copy.activity}</h3>
              <ul>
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
        <section className="dew-card">
          <h2>{copy.other_coin}</h2>
          <p>{copy.other_coin_body}</p>
          {intent && intent.trocador ? (
            <div>
              <button onClick={() => host.transfer.open(intent.trocador)}>
                {fill(copy.pay_other, String(dewAmount))}
              </button>
              <p>{fill(copy.fee, String(dewAmount))}</p>
            </div>
          ) : (
            <p>
              {!funding
                ? reference || (current && current.balance.connected)
                  ? current && current.addressState === "failed"
                    ? copy.address_retry
                    : copy.address_loading
                  : copy.sign_in_first
                : fill(
                    copy.minimum,
                    String(minimum),
                    DewFormat(10000000000, Piconero, "XMR")
                  )}
            </p>
          )}
        </section>
      </div>
    );
  }

  function App() {
    const current = view.value;
    const copy = topupCopy(language.value);
    const words = referralCopy(language.value);
    const linked = current ? current.balance : { connected: false, units: 0 };
    const plans = current && current.account ? current.account.plans : [];
    const fundingAllowed = current ? current.fundingAllowed : hint.fundingAllowed;
    return (
      <main
        className={"dew " + appearance.className()}
        style={appearance.style()}
        lang={copy.language}
        onFrame={frame}
      >
        <h1>Dew</h1>
        <p>{copy.tagline}</p>
        <div className="dew-actions">
          <button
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
            onClick={() => {
              referralsOpen.value = !referralsOpen.value;
              dashboardAt = 0;
            }}
          >
            {referralsOpen.value ? copy.back : copy.referrals}
          </button>
        </div>
        {current && linked.connected ? (
          <div>
            <p>
              {fill(
                copy.signed_in_as,
                current.profile.name || current.profile.accountID
              )}
            </p>
            <DewBalanceDisplay balance={linked} label={copy.balance} />
          </div>
        ) : reference === "" && !referralsOpen.value ? (
          <p>{copy.sign_in_title}</p>
        ) : undefined}
        {referralsOpen.value ? (
          <Referrals connected={linked.connected} />
        ) : fundingAllowed ? (
          <Payments current={current} />
        ) : (
          <p>{words.restricted}</p>
        )}
        {!referralsOpen.value &&
          current &&
          current.account &&
          current.account.storageEnabled &&
          plans.length > 0 && (
            <section className="dew-card">
              <h2>{words.plans}</h2>
              <ul>
                {plans.map((plan) => (
                  <li key={plan.size}>
                    {plan.size} · {fill(words.month, DewFormat(plan.monthlyUnits))} ·{" "}
                    {fill(words.year, DewFormat(plan.yearlyUnits))}
                  </li>
                ))}
              </ul>
            </section>
          )}
        <p>{copy.footer}</p>
      </main>
    );
  }

  return {
    App,
    frame,
    appearance,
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
