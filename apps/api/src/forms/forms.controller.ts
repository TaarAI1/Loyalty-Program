import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { FormsService } from './forms.service';
import { Public } from '../auth/public.decorator';

@Controller('forms')
export class FormsController {
  constructor(private readonly formsService: FormsService) {}

  // ── Questions ────────────────────────────────────────────────────────────────

  @Get('questions')
  getQuestions() {
    return this.formsService.getQuestions();
  }

  @Post('questions')
  createQuestion(@Body() body: { text: string; questionType: string; options?: string[]; status?: string }) {
    return this.formsService.createQuestion(body);
  }

  @Put('questions/:id')
  updateQuestion(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { text?: string; questionType?: string; options?: string[]; status?: string },
  ) {
    return this.formsService.updateQuestion(id, body);
  }

  @Delete('questions/:id')
  deleteQuestion(@Param('id', ParseIntPipe) id: number) {
    return this.formsService.deleteQuestion(id);
  }

  // ── Forms ─────────────────────────────────────────────────────────────────────

  @Get()
  getForms(@Query('type') type?: string) {
    return this.formsService.getForms(type);
  }

  @Post()
  createForm(@Body() body: { name: string; questionIds: number[]; status?: string; type?: string }) {
    return this.formsService.createForm(body);
  }

  @Put(':id/activate-web')
  activateWebForm(@Param('id', ParseIntPipe) id: number) {
    return this.formsService.activateWebForm(id);
  }

  @Put(':id')
  updateForm(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { name?: string; status?: string; questionIds?: number[] },
  ) {
    return this.formsService.updateForm(id, body);
  }

  @Delete(':id')
  deleteForm(@Param('id', ParseIntPipe) id: number) {
    return this.formsService.deleteForm(id);
  }

  // ── Devices ───────────────────────────────────────────────────────────────────

  @Get('devices')
  getDevices(@Query('store') store?: string, @Query('deviceType') deviceType?: string) {
    return this.formsService.getDevices({ store, deviceType });
  }

  @Post('devices')
  createDevice(@Body() body: { name: string; deviceType: string; store?: string }) {
    return this.formsService.createDevice(body);
  }

  @Put('devices/:id')
  updateDevice(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { name?: string; deviceType?: string; store?: string; isActive?: boolean },
  ) {
    return this.formsService.updateDevice(id, body);
  }

  @Delete('devices/:id')
  deleteDevice(@Param('id', ParseIntPipe) id: number) {
    return this.formsService.deleteDevice(id);
  }

  // ── Assignments ───────────────────────────────────────────────────────────────

  @Get('assignments')
  getAssignments() {
    return this.formsService.getAssignments();
  }

  @Post('assignments')
  assignForm(@Body() body: { formId: number; deviceIds: number[] }) {
    return this.formsService.assignForm(body);
  }

  @Delete('assignments/:id')
  deleteAssignment(@Param('id', ParseIntPipe) id: number) {
    return this.formsService.deleteAssignment(id);
  }

  @Put('assignments/:id/activate')
  activateAssignment(@Param('id', ParseIntPipe) id: number) {
    return this.formsService.activateAssignment(id);
  }

  // ── Kiosk (Public — no API key required) ─────────────────────────────────────

  @Public()
  @Get('kiosk/connect')
  kioskConnect(@Query('code') code: string) {
    return this.formsService.kioskConnect(code);
  }

  @Public()
  @Get('kiosk/lookup-customer')
  kioskLookupCustomer(@Query('phone') phone: string, @Query('code') _code: string) {
    return this.formsService.kioskLookupCustomer(phone);
  }

  @Public()
  @Post('kiosk/submit')
  kioskSubmit(
    @Body()
    body: {
      pairingCode: string;
      customerName?: string;
      customerPhone?: string;
      answers: { questionId: number; value: string }[];
    },
  ) {
    return this.formsService.kioskSubmit(body);
  }

  // ── Kiosk responses (JWT-protected — dashboard only) ─────────────────────────

  @Public()
  @Post('kiosk/push-survey')
  kioskPushSurvey(
    @Body() body: { deviceCode: string; customerName?: string; customerPhone?: string },
  ) {
    return this.formsService.kioskPushSurvey(body.deviceCode, body.customerName, body.customerPhone);
  }

  @Public()
  @Get('kiosk/pending-survey')
  kioskPollSurvey(@Query('code') code: string) {
    return this.formsService.kioskPollSurvey(code);
  }

  @Public()
  @Get('kiosk/status')
  kioskStatus(@Query('code') code: string) {
    return this.formsService.kioskStatus(code);
  }

  @Get('kiosk/responses')
  kioskGetResponses(@Query('phone') phone?: string, @Query('tierId') tierId?: string) {
    return this.formsService.kioskGetResponses(phone, tierId);
  }

  @Get('kiosk/responses/:id')
  kioskGetResponse(@Param('id', ParseIntPipe) id: number) {
    return this.formsService.kioskGetResponse(id);
  }

  // ── Web form responses (JWT-protected — dashboard only) ──────────────────────

  @Public()
  @Get('web/active')
  getActiveWebForm() {
    return this.formsService.getActiveWebForm();
  }

  @Public()
  @Get('web/customer')
  getWebCustomer(@Query('retailpro_id') retailproId: string) {
    return this.formsService.getWebCustomer(retailproId);
  }

  @Get('web/responses')
  webGetResponses(@Query('phone') phone?: string) {
    return this.formsService.webGetResponses(phone);
  }

  @Get('web/responses/:id')
  webGetResponse(@Param('id', ParseIntPipe) id: number) {
    return this.formsService.webGetResponse(id);
  }

  @Public()
  @Get('web/validate')
  validateWebSurvey(
    @Query('retailpro_id') retailproId: string,
    @Query('transaction_id') transactionId: string,
  ) {
    return this.formsService.validateWebSurvey(retailproId, transactionId);
  }

  @Public()
  @Post('web/submit')
  webSubmit(@Body() body: {
    formId: number;
    retailproId?: string;
    transactionId?: string;
    tenantId?: string;
    sig?: string;
    customerName?: string;
    customerPhone?: string;
    answers: { questionId: number; value: string }[];
  }) {
    return this.formsService.webSubmit(body);
  }
}
