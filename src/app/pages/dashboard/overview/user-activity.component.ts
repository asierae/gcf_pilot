import { Component, OnInit, inject } from "@angular/core";
import { DatePipe } from "@angular/common";
import { TranslatePipe, TranslateService } from "@ngx-translate/core";
import {
  ApiActivityEvent,
  ApiActivityKind,
  ApiActivityReport,
  ApiActivityUser,
  ApiService,
} from "../../../services/api.service";
import { AuthService } from "../../../services/auth.service";

type Period = "week" | "month";
type SeriesKey = "creations" | "contacts" | "deletions";

interface ChartSeries {
  key: SeriesKey;
  labelKey: string;
}

interface ChartBucket {
  key: string;
  label: string;
  creations: number;
  contacts: number;
  deletions: number;
}

const SERIES: ChartSeries[] = [
  { key: "creations", labelKey: "PORTAL_ACTIVITY.CREATED" },
  { key: "contacts", labelKey: "PORTAL_ACTIVITY.CONTACTED" },
  { key: "deletions", labelKey: "PORTAL_ACTIVITY.DELETED" },
];

const LANGUAGE_LOCALES: Record<string, string> = {
  en: "en-US",
  ru: "ru-RU",
  es: "es-ES",
  fr: "fr-FR",
  zh: "zh-CN",
  ar: "ar",
  vi: "vi-VN",
};

@Component({
  selector: "app-user-activity",
  standalone: true,
  imports: [DatePipe, TranslatePipe],
  templateUrl: "./user-activity.component.html",
  styleUrl: "./user-activity.component.css",
})
export class UserActivityComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly translate = inject(TranslateService);
  private readonly auth = inject(AuthService);

  readonly series = SERIES;
  data?: ApiActivityReport;
  period: Period = "month";
  userId = "";
  error = "";
  chart: ChartBucket[] = [];
  maximum = 1;
  events: ApiActivityEvent[] = [];
  private requestId = 0;

  ngOnInit(): void {
    void this.load(this.period);
  }

  async load(period: Period): Promise<void> {
    const requestId = ++this.requestId;
    this.period = period;
    this.error = "";
    try {
      const data = await this.api.getActivity(period);
      if (requestId !== this.requestId) return;
      this.data = data;
      const ownId = this.auth.currentUserValue?.id;
      const preferred =
        this.userId ||
        (ownId && data.users.some((user) => user.id === ownId) ? ownId : "");
      this.selectUser(
        data.users.some((user) => user.id === preferred)
          ? preferred
          : (data.users[0]?.id ?? ""),
      );
    } catch (error) {
      if (requestId === this.requestId) {
        this.error = error instanceof Error ? error.message : "Error";
      }
    }
  }

  get user(): ApiActivityUser | undefined {
    return this.data?.users.find((user) => user.id === this.userId);
  }

  selectUser(id: string): void {
    this.userId = id;
    this.buildChart();
    this.events =
      this.data?.events.filter((event) => event.userId === id).slice(0, 30) ??
      [];
  }

  barHeight(value: number): number {
    return this.maximum > 0 ? (value / this.maximum) * 100 : 0;
  }

  get chartEmpty(): boolean {
    return this.chart.every(
      (bucket) => !bucket.creations && !bucket.contacts && !bucket.deletions,
    );
  }

  seriesValue(bucket: ChartBucket, key: SeriesKey): number {
    return bucket[key];
  }

  eventKey(kind: ApiActivityKind): string {
    return `PORTAL_ACTIVITY.EVENT_${kind.toUpperCase()}`;
  }

  private buildChart(): void {
    const today = new Date();
    const locale =
      LANGUAGE_LOCALES[this.translate.currentLang() ?? "en"] ?? "en-US";
    const rows =
      this.period === "month"
        ? (this.data?.months ?? [])
        : (this.data?.activity ?? []);
    const buckets: ChartBucket[] = [];

    for (let index = 0; index < 12; index += 1) {
      let date: Date;
      let label: string;
      if (this.period === "month") {
        date = new Date(
          Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11 + index, 1),
        );
        label = date.toLocaleDateString(locale, {
          month: "short",
          timeZone: "UTC",
        });
        // Make the year change visible without widening every tick.
        if (date.getUTCMonth() === 0) {
          label += ` ’${String(date.getUTCFullYear()).slice(2)}`;
        }
      } else {
        const offset = (today.getUTCDay() + 6) % 7;
        date = new Date(
          Date.UTC(
            today.getUTCFullYear(),
            today.getUTCMonth(),
            today.getUTCDate() - offset - (11 - index) * 7,
          ),
        );
        label = date.toLocaleDateString(locale, {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        });
      }

      const key = date.toISOString().slice(0, 10);
      const row = rows.find(
        (item) => item.userId === this.userId && item.period === key,
      );
      buckets.push({
        key,
        label,
        creations: Number(row?.creations ?? 0),
        contacts: Number(row?.contacts ?? 0),
        deletions: Number(row?.deletions ?? 0),
      });
    }

    this.chart = buckets;
    this.maximum = Math.max(
      1,
      ...buckets.flatMap((bucket) => [
        bucket.creations,
        bucket.contacts,
        bucket.deletions,
      ]),
    );
  }
}
