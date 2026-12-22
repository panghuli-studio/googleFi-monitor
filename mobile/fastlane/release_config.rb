module ReleaseConfig
  APP_IDENTIFIER = 'tech.panghuli.googlefimonitor'.freeze
  EDITABLE_STATES = %w[PREPARE_FOR_SUBMISSION DEVELOPER_REJECTED REJECTED METADATA_REJECTED].freeze

  def self.tester_email(env = ENV)
    require 'uri'
    email = env.fetch('TESTFLIGHT_TESTER_EMAIL').strip
    raise ArgumentError, 'A single TestFlight tester email is required' unless URI::MailTo::EMAIL_REGEXP.match?(email)
    email
  end

  def self.ensure_internal_tester!(user, app_id)
    raise ArgumentError, 'The tester must already be an App Store Connect user' unless user
    roles = %w[ACCOUNT_HOLDER ADMIN APP_MANAGER DEVELOPER MARKETING]
    raise ArgumentError, 'The existing user is not eligible for internal testing' if (user.roles & roles).empty?
    unless user.all_apps_visible || user.visible_apps&.any? { |app| app.id == app_id }
      raise ArgumentError, 'The existing user has no access to this app'
    end
  end

  def self.ensure_testflight_group!(group, email)
    return unless group
    raise ArgumentError, 'The acceptance group must be internal and explicitly select builds' unless group.is_internal_group && group.has_access_to_all_builds == false
    unless Array(group.beta_testers).all? { |tester| tester.email.casecmp?(email) }
      raise ArgumentError, 'The acceptance group contains another tester'
    end
  end

  def self.testflight_tester_for_app(testers, app_id)
    matches = testers.select { |tester| Array(tester.apps).any? { |app| app.id == app_id } }
    raise ArgumentError, 'More than one tester record belongs to this app' if matches.length > 1
    matches.first
  end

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
  def self.ensure_profile!(profile, team)
    raise ArgumentError, 'Provisioning profile belongs to another team' unless profile['TeamIdentifier'] == [team]
    entitlements = profile.fetch('Entitlements')
    raise ArgumentError, 'Provisioning profile does not match this app' unless entitlements['application-identifier'] == "#{profile.fetch('ApplicationIdentifierPrefix').first}.#{APP_IDENTIFIER}"
    raise ArgumentError, 'An App Store distribution profile is required' if entitlements['get-task-allow'] || profile.key?('ProvisionedDevices') || profile['ProvisionsAllDevices']
    raise ArgumentError, 'Provisioning profile has expired' unless profile.fetch('ExpirationDate').to_time > Time.now
  end

  def self.ensure_new_build!(builds, number)
    raise ArgumentError, 'Build number must be greater than all uploaded builds' if builds.any? { |b| b.version.to_i >= number.to_i }
  end

  def self.ensure_new_version!(versions)
    blocking = versions.find { |v| !%w[READY_FOR_DISTRIBUTION READY_FOR_SALE REPLACED_WITH_NEW_VERSION REMOVED_FROM_SALE DEVELOPER_REMOVED_FROM_SALE].include?(v.app_store_state) }
    raise ArgumentError, "Version #{blocking.version_string} is #{blocking.app_store_state}; refusing to create another version" if blocking
  end

  def self.ensure_review_details!(details)
    required = %w[contact_first_name contact_last_name contact_phone contact_email notes]
    required += %w[demo_account_name demo_account_password] if details['demo_account_required']
    raise ArgumentError, 'Review contact and demo credentials must be complete' unless required.all? { |key| !details[key].to_s.strip.empty? }
  end

  def self.ensure_release_notes!(env = ENV)
    raise ArgumentError, 'English and Simplified Chinese release notes are required' unless %w[IOS_NOTES_EN IOS_NOTES_ZH].all? { |key| !env[key].to_s.strip.empty? }
  end

  def self.ensure_publishable!(version, number)
    raise ArgumentError, 'Only an approved version awaiting manual release can be published' unless version && version.app_store_state == 'PENDING_DEVELOPER_RELEASE'
    raise ArgumentError, 'Approved version does not contain the requested build' unless version.build && version.build.version == number
  end

  def self.ensure_resubmission!(submission, items, version_id)
    raise ArgumentError, 'Resubmission requires the exact submission with unresolved issues' unless submission && submission.state == 'UNRESOLVED_ISSUES'
    item = items.length == 1 && items.first
    raise ArgumentError, 'Refusing to modify a submission containing other items' unless item && item.app_store_version&.id == version_id
    raise ArgumentError, "Cannot resolve item in #{item.state}" unless %w[REJECTED READY_FOR_REVIEW].include?(item.state)
    item
  end

  def self.ensure_submitted!(version, number)
    raise ArgumentError, 'Apple has not accepted the exact version/build into review' unless version && %w[WAITING_FOR_REVIEW IN_REVIEW].include?(version.app_store_state) && version.build&.version == number
  end

  def self.ensure_sdk!(sdk)
    match = /\Aiphoneos(\d+)(?:\.\d+)*\z/.match(sdk.to_s)
    raise ArgumentError, 'Store uploads require iOS SDK 27 or later' unless match && match[1].to_i >= 27
  end

end
