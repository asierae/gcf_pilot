import { Component, OnInit, inject } from "@angular/core";
import { DatePipe } from "@angular/common";
import { TranslatePipe } from "@ngx-translate/core";
import { ApiService } from "../../../services/api.service";

type Period = "week" | "month";

@Component({
  selector: "app-user-activity",
  standalone: true,
  imports: [DatePipe, TranslatePipe],
  templateUrl: "./user-activity.component.html",
  styleUrl: "./user-activity.component.css",
})
export class UserActivityComponent implements OnInit {
  private readonly api = inject(ApiService);
  data?: Awaited<ReturnType<ApiService["getActivity"]>>;
  period: Period = "week";
  userId = "";
  error = "";
  bars: { date: string; contacts: number; logins: number }[] = [];
  maximum = 1;
  private requestId = 0;

  ngOnInit(): void { void this.load(this.period); }

  async load(period: Period): Promise<void> {
    const requestId = ++this.requestId;
    this.period = period;
    this.data = undefined;
    this.error = "";
    try {
      const data = await this.api.getActivity(period);
      if (requestId !== this.requestId) return;
      this.data = data;
      this.selectUser(data.users.some(u => u.id === this.userId) ? this.userId : data.users[0]?.id ?? "");
    } catch (error) {
      if (requestId === this.requestId) this.error = error instanceof Error ? error.message : "Error";
    }
  }

  get user() { return this.data?.users.find(u => u.id === this.userId); }

  selectUser(id: string): void {
    this.userId = id;
    const activity = this.data?.activity.filter(row => row.userId === id) ?? [];
    const today = new Date();
    this.bars = Array.from({ length: 12 }, (_, i) => {
      const date = new Date(today);
      if (this.period === "month") {
        date.setUTCDate(1);
        date.setUTCMonth(date.getUTCMonth() - 11 + i);
      } else {
        date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7 - (11 - i) * 7);
      }
      const key = date.toISOString().slice(0, 10);
      const row = activity.find(item => item.period === key);
      return { date: key, contacts: row?.contacts ?? 0, logins: row?.logins ?? 0 };
    });
    this.maximum = Math.max(1, ...this.bars.map(row => Math.max(row.contacts, row.logins)));
  }
}
