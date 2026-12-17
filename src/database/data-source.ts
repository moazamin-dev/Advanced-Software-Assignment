import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { configuration } from '../config/configuration';
import { buildDataSourceOptions } from './typeorm.config';

const config = configuration();

const dataSource = new DataSource(buildDataSourceOptions(config));

export default dataSource;
