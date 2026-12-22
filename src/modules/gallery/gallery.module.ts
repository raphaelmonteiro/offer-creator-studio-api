import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GalleryImage } from './entities/gallery-image.entity';
import { GalleryFolder } from './entities/gallery-folder.entity';
import { GalleryService } from './gallery.service';
import { GalleryPhotoImportService } from './gallery-photo-import.service';
import { GalleryPhotoMeasureService } from './gallery-photo-measure.service';
import { GalleryController } from './gallery.controller';
import { GalleryProductsController } from './gallery-products.controller';
import { ClientPreferredImagesService } from './client-preferred-images.service';
import { GalleryImageEanService } from './gallery-image-ean.service';
import { GalleryProductLinkService } from './gallery-product-link.service';
import { GalleryProductInfoService } from './gallery-product-info.service';
import { UploadsModule } from '../uploads/uploads.module';

@Module({
  imports: [TypeOrmModule.forFeature([GalleryImage, GalleryFolder]), UploadsModule],
  // A ordem conta: `GalleryProductsController` tem `GET :id` e vem depois de `GET folders`.
  controllers: [GalleryController, GalleryProductsController],
  providers: [
    GalleryService,
    ClientPreferredImagesService,
    GalleryImageEanService,
    GalleryProductLinkService,
    GalleryPhotoImportService,
    GalleryProductInfoService,
    GalleryPhotoMeasureService,
  ],
  exports: [
    GalleryService,
    GalleryProductLinkService,
    GalleryPhotoImportService,
    GalleryPhotoMeasureService,
  ],
})
export class GalleryModule {}
