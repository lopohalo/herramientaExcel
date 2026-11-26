import { interpretarImportePegado } from './importe-pegado';
import { Component, Inject, LOCALE_ID, OnInit, Output } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogRef,
} from '@angular/material/dialog';
import localeEs from '@angular/common/locales/es';
import { FormatNumberPipe } from './pipe';

@Component({
  selector: 'app-modal-tabla',
  templateUrl: './modal.component.html',
  styleUrls: ['./modal.component.scss'],
  providers: [FormatNumberPipe],
})
export class ModalTablaComponent implements OnInit {
  cuentaCorrienteNoCorriente: any = 'no';
  cuentaCorriente: any = 'no';
  mostrarCorrientesyNoCorrientes = false;
  valorCorriente = new Array(this.data.data.length).fill(null);
  valorNormalSaldo = new Array(this.data.data.length).fill(null);
  selectedAccountType = new Array(this.data.data.length).fill('current');
  objetos: any = [];
  objetosCopia: any = [];
  mostrarSaldoAnterior = false;
  mostrarCompartidosCorriente = false;
  mostrarAjusteCorrienteNoCorriente = false;
  valoresCorrientes: number[] = [];
  valoresNoCorrientes: number[] = [];
  saldosAnteriores: number[] = [];
  nuevosSaldos: number[] = [];
  saldosAnterioresOriginales: number[] = [];
  nuevosSaldosOriginales: number[] = [];
  totalesDistribucion: number[] = [];
  errorAjuste = '';
  esChip = false;
  noRecalcular: boolean[] = [];
  debitos: number[] = [];
  creditos: number[] = [];
  basesChip: any[] = [];
  constructor(
    @Inject(MAT_DIALOG_DATA)
    public data: any,
    private dialogRef1: MatDialogRef<ModalTablaComponent>,
    private dialog1: MatDialog
  ) {}

  ngOnInit(): void {
    if (this.data && this.data.tipo === 'ajustarCorrienteNoCorriente') {
      this.mostrarAjusteCorrienteNoCorriente = true;
      this.esChip = this.data.reporte === 'chip';
      this.noRecalcular = this.data.data.map((item: any) => this.esChip && item.chipNoRecalcular === true);
      this.debitos = this.data.data.map((item: any) => Number(item.debito) || 0);
      this.creditos = this.data.data.map((item: any) => Number(item.credito) || 0);
      this.basesChip = this.data.data.map((item: any) => ({ ...((this.data.basesChip || []).find((base: any) => base.codigo === item.codigo) || item) }));
      this.valoresCorrientes = this.data.data.map(
        (item: any) => Number(item.tipoDeCuenta) || 0
      );
      this.valoresNoCorrientes = this.data.data.map(
        (item: any) => Number(item.compartidoTipo) || 0
      );
      this.saldosAnteriores = this.data.data.map(
        (item: any) => Number(item.saldoAnterior) || 0
      );
      this.nuevosSaldos = this.data.data.map(
        (item: any) => Number(item.nuevoSaldo) || 0
      );
      this.saldosAnterioresOriginales = [...this.saldosAnteriores];
      this.nuevosSaldosOriginales = [...this.nuevosSaldos];
      this.totalesDistribucion = this.data.data.map(
        (item: any) => Number(item.nuevoSaldo) || 0
      );
      return;
    }
    if (this.data && this.data.tipo === 'compartidoCuenta') {
      this.mostrarCompartidosCorriente = true;
    }
    if (this.data && this.data.tipo === 'despues') {
      this.mostrarSaldoAnterior = true;
    }
    if (this.data.configuracion) {
      this.objetosCopia = this.data.data;
      this.mostrarCorrientesyNoCorrientes = true;
    }
    console.log(this.data.data);
  }

  onAccept() {
    let obj = {
      cuentaCorrienteNoCorriente: this.cuentaCorrienteNoCorriente,
      cuentaCorriente: this.cuentaCorriente,
    };
    this.dialogRef1.close(obj);
  }

  pegarImporte(evento: ClipboardEvent, indice: number, campo: 'corriente' | 'noCorriente' | 'saldoAnterior' | 'debito' | 'credito' | 'nuevoSaldo'): void {
    evento.preventDefault();
    const valor = interpretarImportePegado(evento.clipboardData?.getData('text/plain') || '');
    if (valor === null) {
      this.errorAjuste = 'El valor pegado no es válido. Pega un solo importe, por ejemplo 1.739.891.084,50.';
      return;
    }
    this.errorAjuste = '';
    if (campo === 'corriente') {
      this.valoresCorrientes[indice] = valor;
      this.actualizarDesdeCorriente(indice);
    } else if (campo === 'noCorriente') {
      this.valoresNoCorrientes[indice] = valor;
      this.actualizarDesdeNoCorriente(indice);
    } else if (campo === 'debito' || campo === 'credito') {
      (campo === 'debito' ? this.debitos : this.creditos)[indice] = valor;
      this.actualizarMovimientos(indice);
    } else if (campo === 'nuevoSaldo') {
      this.nuevosSaldos[indice] = valor;
      this.totalesDistribucion[indice] = valor;
    } else {
      this.saldosAnteriores[indice] = valor;
      this.actualizarSaldoAnterior(indice);
    }
    (evento.target as HTMLInputElement).value = String(valor);
  }

  totalDistribuido(index: number): number {
    return (Number(this.valoresCorrientes[index]) || 0) +
      (Number(this.valoresNoCorrientes[index]) || 0);
  }

  diferenciaAjuste(index: number): number {
    return this.totalesDistribucion[index] - this.totalDistribuido(index);
  }

  intercambiarDistribucion(index: number): void {
    const valorCorriente = Number(this.valoresCorrientes[index]) || 0;
    const valorNoCorriente = Number(this.valoresNoCorrientes[index]) || 0;
    this.valoresCorrientes[index] = valorNoCorriente;
    this.valoresNoCorrientes[index] = valorCorriente;
    this.errorAjuste = '';
  }

  actualizarDesdeCorriente(index: number): void {
    if (this.esChip && this.noRecalcular[index]) return;
    this.valoresNoCorrientes[index] =
      this.totalesDistribucion[index] -
      (Number(this.valoresCorrientes[index]) || 0);
  }

  actualizarDesdeNoCorriente(index: number): void {
    if (this.esChip && this.noRecalcular[index]) return;
    this.valoresCorrientes[index] =
      this.totalesDistribucion[index] -
      (Number(this.valoresNoCorrientes[index]) || 0);
  }

  actualizarSaldoAnterior(index: number): void {
    if (this.esChip) { this.actualizarMovimientos(index); return; }
    const saldoAnterior = Number(this.saldosAnteriores[index]) || 0;
    const diferencia = saldoAnterior - this.saldosAnterioresOriginales[index];
    const nuevoSaldo = Math.round((this.nuevosSaldosOriginales[index] + diferencia) * 100) / 100;
    const totalAnterior = this.totalesDistribucion[index];
    const corrienteAnterior = Number(this.valoresCorrientes[index]) || 0;
    const noCorrienteAnterior = Number(this.valoresNoCorrientes[index]) || 0;
    const cambio = Math.round((nuevoSaldo - totalAnterior) * 100) / 100;

    this.nuevosSaldos[index] = nuevoSaldo;
    this.totalesDistribucion[index] = nuevoSaldo;
    // Conservar el importe menor y aplicar todo el cambio al mayor.
    if ((corrienteAnterior !== 0 && noCorrienteAnterior === 0) ||
        (corrienteAnterior !== 0 && noCorrienteAnterior !== 0 && corrienteAnterior > noCorrienteAnterior)) {
      this.valoresCorrientes[index] = Math.round((corrienteAnterior + cambio) * 100) / 100;
    } else {
      this.valoresNoCorrientes[index] = Math.round((noCorrienteAnterior + cambio) * 100) / 100;
    }
    this.errorAjuste = '';
  }

  cambiarModoChip(index: number): void {
    if (!this.esChip || this.noRecalcular[index]) return;
    const base = this.basesChip[index];
    this.saldosAnteriores[index] = Number(base.saldoAnterior) || 0;
    this.debitos[index] = Number(base.debito) || 0;
    this.creditos[index] = Number(base.credito) || 0;
    this.valoresCorrientes[index] = Number(base.tipoDeCuenta) || 0;
    this.valoresNoCorrientes[index] = Number(base.compartidoTipo) || 0;
    this.nuevosSaldos[index] = Number(base.nuevoSaldo) || 0;
    this.totalesDistribucion[index] = this.nuevosSaldos[index];
    this.errorAjuste = '';
  }

  actualizarMovimientos(index: number): void {
    if (!this.esChip || this.noRecalcular[index]) return;
    const deudora = ['1', '5', '6', '7', '8'].includes(String(this.data.data[index].codigo).split('.')[0]);
    const nuevoSaldo = Math.round(((Number(this.saldosAnteriores[index]) || 0) + (deudora ? 1 : -1) *
      ((Number(this.debitos[index]) || 0) - (Number(this.creditos[index]) || 0))) * 100) / 100;
    const cambio = nuevoSaldo - this.totalesDistribucion[index];
    const corriente = Number(this.valoresCorrientes[index]) || 0;
    const noCorriente = Number(this.valoresNoCorrientes[index]) || 0;
    if (Math.abs(corriente) > Math.abs(noCorriente)) {
      this.valoresCorrientes[index] = Math.round((corriente + cambio) * 100) / 100;
      this.valoresNoCorrientes[index] = Math.round((nuevoSaldo - this.valoresCorrientes[index]) * 100) / 100;
    } else {
      this.valoresNoCorrientes[index] = Math.round((noCorriente + cambio) * 100) / 100;
      this.valoresCorrientes[index] = Math.round((nuevoSaldo - this.valoresNoCorrientes[index]) * 100) / 100;
    }
    this.nuevosSaldos[index] = nuevoSaldo;
    this.totalesDistribucion[index] = nuevoSaldo;
  }

  guardarAjustes(): void {
    if (this.esChip) {
      const importes = [this.saldosAnteriores, this.debitos, this.creditos, this.nuevosSaldos, this.valoresCorrientes, this.valoresNoCorrientes];
      if (importes.some(valores => valores.some(v => v === null || v === undefined || !Number.isFinite(Number(v))))) {
        this.errorAjuste = 'Completa todos los importes con números válidos. Usa 0 cuando corresponda.';
        return;
      }
      const recalculadas = this.data.data.filter((_item: any, i: number) => !this.noRecalcular[i]);
      if (recalculadas.some((a: any) => recalculadas.some((b: any) => a !== b && String(b.codigo).startsWith(`${a.codigo}.`)))) {
        this.errorAjuste = 'Para recalcular, selecciona una cuenta padre o sus auxiliares, no ambos. Con No recalcular sí puedes editar ambos.';
        return;
      }
    }
    const resultado = this.data.data.map((item: any, index: number) => ({
      ...item,
      ...(this.esChip ? { debito: Number(this.debitos[index]), credito: Number(this.creditos[index]), chipNoRecalcular: this.noRecalcular[index] } : {}),
      saldoAnterior: Number(this.saldosAnteriores[index]) || 0,
      nuevoSaldo: Number(this.nuevosSaldos[index]) || 0,
      tipoDeCuenta: Number(this.valoresCorrientes[index]) || 0,
      compartidoTipo: Number(this.valoresNoCorrientes[index]) || 0,
    }));
    this.dialogRef1.close(resultado);
  }

  verificarCorriente(): void {
    if (
      this.valorCorriente.every(
        (valor) => valor !== null && valor !== undefined
      )
    ) {
      this.data.data.forEach((item: any, index: any) => {
        console.log(item, index);
        item.tipoDeCuenta = this.valorCorriente[index];
        console.log(item.tipoDeCuenta);
        item.compartidoTipo = item.nuevoSaldo - item.tipoDeCuenta;
        console.log(item);
        this.objetos.push(item);
      });
      this.data.data = [];
      this.dialogRef1.close(this.objetos);
    } else {
      alert('Faltan datos para llenar por favor verifique');
    }
  }

  verificarCorrienteDespues(): void {
    if (
      this.valorNormalSaldo.every(
        (valor) => valor !== null && valor !== undefined
      )
    ) {
      this.data.data.forEach((item: any, index: any) => {
        if (this.selectedAccountType[index] === 'current') {
          item.tipoDeCuenta = this.valorNormalSaldo[index];
        } else {
          item.compartidoTipo = this.valorNormalSaldo[index];
        }
        console.log(item);
        this.objetos.push(item);
      });
      this.data.data = [];
      this.dialogRef1.close(this.objetos);
    } else {
      alert('Faltan datos para llenar por favor verifique');
    }
  }

  verificarSaldoAnterior() {
    this.data.data.forEach((item: any, index: any) => {
      console.log(item, index);
      item.saldoAnterior = this.valorNormalSaldo[index];
      console.log(item.tipoDeCuenta);
      this.objetos.push(item);
    });
    this.data.data = [];
    this.dialogRef1.close(this.objetos);
  }
  onCancel() {
    this.dialog1.closeAll();
  }
}
