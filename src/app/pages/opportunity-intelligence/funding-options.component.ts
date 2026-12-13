import {Component, Input, OnChanges} from '@angular/core';
import type {ExpertReview, ResearchOutput} from '../../models/opportunity-review';
import {fundingOptions} from './funding-options';

@Component({
  selector:'app-funding-options',standalone:true,
  templateUrl:'./funding-options.component.html',styleUrl:'./funding-options.component.css',
})
export class FundingOptionsComponent implements OnChanges {
  @Input({required:true}) output!:ResearchOutput;
  @Input({required:true}) conceptId!:string;
  @Input() review?:ExpertReview;
  options!:ReturnType<typeof fundingOptions>;
  ngOnChanges() { this.options=fundingOptions(this.output,this.conceptId,this.review); }
}
