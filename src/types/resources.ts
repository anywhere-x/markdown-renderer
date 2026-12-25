/** 占位符资源（Parser 产出，Mounter 消费） */
export type PendingResource =
  | { id: string; type: 'code'; code: { text: string; lang: string; raw: string } }
  | { id: string; type: 'image'; imageData: ImageData }
  | { id: string; type: 'table'; tableData: TableData };

export interface ImageData {
  src: string;
  alt: string;
}

export interface TableCell {
  text: string;
  align: string;
}

export interface TableData {
  header: TableCell[];
  rows: TableCell[][];
}
