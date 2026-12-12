import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-research-activity',
  standalone: true,
  templateUrl: './research-activity.component.html',
  styleUrl: './research-activity.component.css',
})
export class ResearchActivityComponent {
  @Input({ required: true }) title = '';
  @Input() detail = '';
}
