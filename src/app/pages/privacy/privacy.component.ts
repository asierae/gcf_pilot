import { Component, OnDestroy, OnInit, inject } from "@angular/core";
import { RouterLink } from "@angular/router";
import { Title } from "@angular/platform-browser";

/**
 * Public privacy policy. The content is deliberately written in English only:
 * it is the authoritative legal version, and any translation is informative.
 */
@Component({
  selector: "app-privacy",
  standalone: true,
  imports: [RouterLink],
  templateUrl: "./privacy.component.html",
  styleUrl: "./privacy.component.css",
})
export class PrivacyComponent implements OnInit, OnDestroy {
  private readonly title = inject(Title);
  private previousTitle = "";

  readonly contactEmail = "contact@averacapitalaccess.com";
  readonly lastUpdated = "5 December 2026";

  ngOnInit(): void {
    this.previousTitle = this.title.getTitle();
    this.title.setTitle("Privacy Policy — Avera Capital Access");
    window.scrollTo(0, 0);
  }

  ngOnDestroy(): void {
    if (this.previousTitle) {
      this.title.setTitle(this.previousTitle);
    }
  }
}
