module ReleaseConfig
  APP_IDENTIFIER = 'tech.panghuli.googlefimonitor'.freeze
  EDITABLE_STATES = %w[PREPARE_FOR_SUBMISSION DEVELOPER_REJECTED REJECTED METADATA_REJECTED].freeze

  def self.version(env = ENV)
    value = env.fetch('IOS_VERSION')
    raise ArgumentError, 'IOS_VERSION must be a three-part version' unless value.match?(/\A\d+\.\d+\.\d+\z/)
    value
  end

  def self.build_number(env = ENV)
    value = env.fetch('IOS_BUILD_NUMBER')
    raise ArgumentError, 'IOS_BUILD_NUMBER must be a positive integer' unless value.match?(/\A[1-9]\d*\z/)
    value
  end

  def self.api_key_options(env = ENV)
    type = env.fetch('ASC_API_KEY_TYPE')
    raise ArgumentError, 'ASC_API_KEY_TYPE must be team or individual' unless %w[team individual].include?(type)
    issuer = env['ASC_API_ISSUER_ID'].to_s.strip
    if type == 'team'
      raise ArgumentError, 'Team keys require ASC_API_ISSUER_ID' unless issuer.match?(/\A[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\z/i)
    elsif !issuer.empty?
      raise ArgumentError, 'Individual keys must omit ASC_API_ISSUER_ID'
    end
    path = File.expand_path(env.fetch('ASC_API_KEY_PATH'))
    raise ArgumentError, 'ASC_API_KEY_PATH must name a readable private key file' unless File.file?(path) && File.readable?(path)
    raise ArgumentError, 'Private key permissions must exclude group and other users (chmod 600)' unless (File.stat(path).mode & 0o077).zero?
    { key_id: env.fetch('ASC_API_KEY_ID'), issuer_id: type == 'team' ? issuer : nil,
      key_filepath: path, in_house: false }
  end

  def self.ensure_editable!(version)
    raise ArgumentError, 'Create the intended App Store version before syncing or submitting' unless version
    return if EDITABLE_STATES.include?(version.app_store_state)
    raise ArgumentError, "Version #{version.version_string} is #{version.app_store_state}; refusing to modify or withdraw it"
  end

  def self.ensure_valid_build!(build)
    raise ArgumentError, 'The requested build has not been uploaded' unless build
    raise ArgumentError, "Build is #{build.processing_state}, not VALID" unless build.processing_state == 'VALID'
    raise ArgumentError, 'The requested build has expired' if build.expired
  end
end
