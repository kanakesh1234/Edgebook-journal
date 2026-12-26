# Math Edge — Quantitative Methods & Paper References

All formulas, assumptions, and academic references for `src/lib/math-edge/` live here so the Edgebook UI remains clean, visual, and jargon-free.

---

## 1. Core Foundations (`src/lib/math-edge/stats.ts`)

- **R-Multiple**: $R_i = \text{Net P\&L}_i / \text{Initial Risk}_i$. Trades without a valid initial stop loss are excluded (`r = null`), never backfilled or set to `0`.
- **Basics**: Sample mean ($\hat{\mu}$), median, unbiased sample variance ($s^2$, $\text{ddof}=1$), standard deviation ($s$), standard error ($\text{SE} = s/\sqrt{n}$), $t$-statistic ($t = \hat{\mu}/\text{SE}$), adjusted Fisher-Pearson skewness ($\hat{\gamma}_3$), adjusted excess kurtosis ($\hat{\gamma}_4^{\text{ex}}$), win rate, breakeven win rate ($L / (W + L)$), payoff ratio ($W / L$), profit factor ($\sum R^+ / |\sum R^-|$).
- **Risk-Adjusted**:
  - $\text{SQN} = (\hat{\mu} / s) \cdot \sqrt{\min(n, 100)}$ (Van Tharp).
  - Per-trade Sharpe $\widehat{SR} = \hat{\mu} / s$; per-trade Sortino $= \hat{\mu} / \sqrt{\frac{1}{n}\sum_{R_i < 0} R_i^2}$.
- **Win Rate Inference**: Wilson 95% score interval + Bayesian $\text{Beta}(1 + W, 1 + L)$ posterior and $P(\text{WR} > \text{BE}) = 1 - I_{\text{BE}}(1 + W, 1 + L)$.
- **Sequence Diagnostics**: Markov win/loss transition matrix + Wald-Wolfowitz runs test.

---

## 2. Advanced Inference (`src/lib/math-edge/advanced.ts`)

### 2.1 Probabilistic & Deflated Sharpe Ratio, MinTRL
- **Papers**:
  - Bailey, D. H., & López de Prado, M. (2012). *The Sharpe Ratio Efficient Frontier*. Journal of Risk, 15(2), 3–44.
  - Bailey, D. H., & López de Prado, M. (2014). *The Deflated Sharpe Ratio: Correcting for Selection Bias, Backtest Overfitting and Non-Normality*. Journal of Portfolio Management, 40(5), 94–107.
- **Formulas**:
  - Non-normal variance factor (with raw kurtosis $\hat{\gamma}_4 = \hat{\gamma}_4^{\text{ex}} + 3$):
    $$v = \max\!\left(0.05,\; 1 - \hat{\gamma}_3 \widehat{SR} + \frac{\hat{\gamma}_4 - 1}{4}\widehat{SR}^2\right), \qquad \sigma(\widehat{SR}) = \sqrt{\frac{v}{n - 1}}$$
  - Probabilistic Sharpe Ratio: $\widehat{PSR}(SR^*) = \Phi\!\left(\frac{\widehat{SR} - SR^*}{\sigma(\widehat{SR})}\right)$.
  - Expected maximum Sharpe under $H_0$ across $N$ trials (counting every setup×time×side slice and every decision rule bucket tested, $N \ge 1$; $\gamma \approx 0.5772156649$):
    $$SR_0 = \sqrt{V[\{\widehat{SR}_k\}]} \cdot \left[(1 - \gamma)\Phi^{-1}\!\left(1 - \frac{1}{N}\right) + \gamma\Phi^{-1}\!\left(1 - \frac{1}{N e}\right)\right]$$
    with $V[\{\widehat{SR}_k\}]$ floored at the null sampling variance $1 / (n - 1)$ when $N > 1$.
  - Deflated Sharpe Ratio: $\widehat{DSR} = \widehat{PSR}(SR_0)$.
  - Minimum Track Record Length (at $\alpha = 0.95$, $z_{0.95} \approx 1.6449$):
    $$\text{MinTRL} = \left\lceil 1 + v \cdot \left(\frac{z_{0.95}}{\widehat{SR} - SR_0}\right)^2 \right\rceil \quad (\text{for } \widehat{SR} > SR_0)$$

### 2.2 Probability of Backtest Overfitting (PBO)
- **Paper**: Bailey, D. H., Borwein, J., López de Prado, M., & Zhu, Q. J. (2017). *The Probability of Backtest Overfitting*. Journal of Computational Finance, 20(4), 39–69.
- **Method**: Combinatorially Symmetric Cross-Validation (CSCV) over $S \in \{4, 6, 8\}$ contiguous time blocks (up to $\binom{8}{4} = 70$ balanced IS/OOS splits) across all candidate decision rules. For each split $c$, select the IS-best rule $n^*$ and compute its OOS relative rank $\bar{\omega}_c = \text{rank}_{\text{OOS}}(n^*) / (N + 1)$ and logit $\lambda_c = \ln(\bar{\omega}_c / (1 - \bar{\omega}_c))$. $\text{PBO} = \frac{1}{|C|}\sum_c \mathbf{1}(\lambda_c \le 0)$.

### 2.3 Stationary Bootstrap
- **Paper**: Politis, D. N., & Romano, J. P. (1994). *The Stationary Bootstrap*. Journal of the American Statistical Association, 89(428), 1303–1313.
- **Method**: 10,000 fixed-seed circular resamples with geometric block lengths (mean block length $b = \text{clamp}(\text{round}(1 + 2|\hat{\rho}_1| n^{1/3}), 2, \lfloor\sqrt{n}\rfloor)$). Preserves serial dependence while keeping resampled paths stationary. Continuity-adjusted probability $(k + 0.5)/(B + 1)$ never rounds to `100%`.

### 2.4 Anytime-Valid Betting Confidence Sequence & E-Value
- **Paper**: Waudby-Smith, I., & Ramdas, A. (2024). *Estimating means of bounded random variables by betting*. Journal of the Royal Statistical Society Series B, 86(1), 1–27.
- **R Bounds**: Stated and tested on $R_t \in [-3.0R, +10.0R]$ (rescaled to $X_t \in [0, 1]$ with $m_0 = 3/13$; out-of-range R values are clipped and counted in `clippedCount`).
- **Method**: Strictly predictable Online Newton Step (ONS) betting fraction $\lambda_t \in [0, 0.75/m]$ forming a nonnegative supermartingale $K_t(m) = \prod_{i=1}^t (1 + \lambda_i(X_i - m))$ under $H_0: \mathbb{E}[X] \le m$. By Ville's inequality, $\mathbb{P}_{H_0}(\exists t : K_t(m_0) \ge 1/\alpha) \le \alpha$ ($\alpha = 0.05 \Rightarrow 1/\alpha = 20$). The anytime-valid lower bound $L_t^R$ is computed by bisection on $m$. `"Edge is real"` is shown **only** when $L_t^R > 0$ (and never on sample data).

### 2.5 Bayesian Hierarchical Shrinkage (Setups & Portfolio)
- **Model**: Normal-Normal Empirical Bayes hierarchical model. Between-setup variance $\tau^2$ is estimated via DerSimonian-Laird method of moments (clamped to $[0.04, 1.5]$).
  - Shrinkage weight $B_j = \frac{\sigma^2 / n_j}{\sigma^2 / n_j + \tau^2}$, shrunk mean $\hat{\mu}_j = (1 - B_j)\bar{r}_j + B_j \mu_0$, posterior SD $\sqrt{(1/\tau^2 + n_j/\sigma^2)^{-1}}$, and one-sided 95% lower bound $\hat{\mu}_j - 1.6449 \cdot \text{SD}_j$.
  - **Minimum sample gate**: Cells with $n_j < 20$ are never tested for significance, rendered faded, and receive no star (`★`). Star requires $n_j \ge 20$, posterior lower bound $> 0$, and Benjamini-Hochberg FDR $q < 0.05$.
- **Portfolio Posterior**: Weakly informative skeptical prior $\mu \sim \mathcal{N}(0, 1^2)$ updated with sample likelihood $\mathcal{N}(\hat{\mu}, s^2 / n)$ to produce a conservative 95% posterior lower bound $\hat{\mu}_{\text{post}} - 1.6449 \cdot \text{SD}_{\text{post}}$.

### 2.6 Bayesian Online Changepoint Detection (BOCPD)
- **Paper**: Adams, R. P., & MacKay, D. J. C. (2007). *Bayesian Online Changepoint Detection*. arXiv:0710.3742.
- **Method**: Exact conjugate Normal-Inverse-Gamma (NIG) Student-$t$ predictive BOCPD with constant hazard $H = 1/45$ per trade. Posterior mass on recent run lengths is weighted by whether post-changepoint mean degraded below pre-changepoint mean, yielding `decayProb` and `stabilityScore = 1 - decayProb`.

### 2.7 Risk-Constrained Kelly & CVaR
- **Paper**: Busseti, E., Ryu, E. K., & Boyd, S. (2016). *Risk-Constrained Kelly Gambling*. Journal of Investing, 25(3), 118–134.
- **Method**: Maximizes empirical log-growth $\frac{1}{n}\sum_i \ln(1 + f R_i)$ subject to the drawdown-risk constraint $\frac{1}{n}\sum_i (1 + f R_i)^{-\lambda} \le 1$ with $\lambda = \ln(20)/\ln(2) \approx 4.3219$ (bounding $\mathbb{P}(\inf_t W_t / W_0 \le 0.5) \le 0.05$), returning $0$ whenever cautious edge $\le 0$.
- **CVaR 95%**: Mean loss magnitude of the worst 5% of trades in R. Both safe risk per trade and CVaR 95% are expressed in **dollars of remaining drawdown room** (`safeRiskDollars = f * remainingDrawdownRoomDollars`).

---

## 3. Upgraded Math Edge Score (0–100)

| Pillar | Max | Scale Definition |
| :--- | :---: | :--- |
| Deflated Sharpe Probability | 30 | $30 \times \text{clamp}((\text{DSR} - 0.5) / 0.5,\; 0,\; 1)$ |
| Posterior Lower-Bound Expectancy | 25 | $25 \times \text{clamp}(\text{postLower95R} / 0.25,\; 0,\; 1)$ |
| Survival | 20 | $20 \times \text{clamp}(1 - \text{RoR},\; 0,\; 1)$ (neutral `10` if no firm DD rule) |
| Walk-Forward & Changepoint Stability | 15 | $15 \times (0.5 \cdot \text{clamp}(E_{\text{last30}}/E_{\text{first70}}, 0, 1) + 0.5 \cdot \text{stabilityScore})$ |
| Tail Risk (CVaR 95%) | 10 | $10 \times \text{clamp}(1 - \max(0, \text{CVaR}_{95} - 1.0) / 1.5,\; 0,\; 1)$ |

- **Locked** under 30 R-tracked trades; **Provisional** under 100 trades; capped at **30** if expectancy $\le 0$.
- **`"Edge is real"`** is granted strictly when the anytime-valid lower bound $> 0$ (and never on sample data).
