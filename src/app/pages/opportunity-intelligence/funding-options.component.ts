import {Component, Input, OnChanges} from '@angular/core';
import type {ExpertReview, ResearchOutput} from '../../models/opportunity-review';
import {fundingOptions} from './funding-options';
import {GcfFormsComponent} from './gcf-forms.component';

@Component({
  selector:'app-funding-options',standalone:true,
  imports:[GcfFormsComponent],
  templateUrl:'./funding-options.component.html',styleUrl:'./funding-options.component.css',
})
export class FundingOptionsComponent implements OnChanges {
  @Input({required:true}) output!:ResearchOutput;
  @Input({required:true}) conceptId!:string;
  @Input() review?:ExpertReview;
  @Input() applicantReportId?:string;
  gcfGroup?:string;
  options!:ReturnType<typeof fundingOptions>;
  ngOnChanges() {
    this.options=fundingOptions(this.output,this.conceptId,this.review);
    this.gcfGroup=this.options.groups.find(group=>group.key!=='pending' && group.cards.some(card=>
      ['Green Climate Fund','GCF','Simplified Approval Process','Project Preparation Facility'].includes(card.route)))?.key;
  }
}
